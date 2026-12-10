// The production iMac helper's side of the platform, without the network or
// the database: which jobs it is told about, what a report may hold, and when
// the evidence says the import and the NAS upload are done. Tested on its own.
//
// Josh, 2026-11-26: the import is done when images from every photographer
// part are in the job's PHOTO IMPORT folder; the upload is done when the files
// are on the NAS in PHOTOS/<YY Job>.

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

/** A helper key: 32 random bytes, shown once. Only its SHA-256 is stored. */
export function newHelperKey() {
  const key = `snaph_${randomBytes(32).toString("base64url")}`;
  return { key, hash: hashHelperKey(key) };
}

export function hashHelperKey(key: string) {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function looksLikeHelperKey(value: string) {
  return /^snaph_[A-Za-z0-9_-]{43}$/.test(value);
}

/** "26 Delco Phantoms Ice Hockey": the two-digit year of the first photo day, then the job's name made safe for a folder. */
export function defaultFolderName(jobName: string, firstPhotoDay: string | null, today: string): string {
  const year = (firstPhotoDay && /^\d{4}/.test(firstPhotoDay) ? firstPhotoDay : today).slice(2, 4);
  const name = jobName.replace(/[/:]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "");
  return `${year} ${name}`;
}

export type HelperJobRow = {
  id: string;
  name: string;
  status: string;
  nas_folder: string | null;
  production_started_at: string | null;
  days: string[];
};

export type HelperJob = {
  id: string;
  folder: string;
  /** Make the folder and session if they are missing. */
  create: boolean;
  /** Count images in PHOTO IMPORT. */
  import: boolean;
  /** Count images on the NAS. */
  upload: boolean;
  /** Check the team cut-out folders on the NAS (see lib/helper/qa.ts). */
  qa: boolean;
  /** List the team folders and finished composites for the Teams board (see lib/production/comp-board.ts). */
  teams: boolean;
};

const DAY = 86_400_000;

/**
 * What the helper is told each run. Folders are made only for jobs in
 * production that started after this computer was connected, so folders made
 * by hand under other names are never doubled. A job's folders are counted
 * while it is in production, and afterwards until the NAS copy is seen, for
 * up to 60 days after its last photo day. Its team cut-out folders are
 * checked while its team QA step is open, and listed for the Teams board while
 * that step or its Team composites step is open.
 */
export function helperJobs(
  rows: HelperJobRow[],
  evidence: Map<string, { import_done_at: string | null; upload_done_at: string | null }>,
  opts: { connectedAt: string; today: string; qa?: Set<string>; teams?: Set<string> },
): HelperJob[] {
  const out: HelperJob[] = [];
  const todayMs = Date.parse(`${opts.today}T00:00:00Z`);
  for (const j of rows) {
    const days = [...j.days].sort();
    const last = days.at(-1) ?? null;
    if (last && todayMs - Date.parse(`${last}T00:00:00Z`) > 60 * DAY) continue;
    const e = evidence.get(j.id);
    const inProduction = j.status === "in_production";
    const create = inProduction && !!j.production_started_at && j.production_started_at >= opts.connectedAt;
    // Counted for as long as the job is in production, so the job page's
    // folder panel keeps up after the import and the NAS copy are seen (it
    // used to stop there, and showed TEAMS as empty for good). After that,
    // only until the NAS copy is seen.
    const watchImport = inProduction;
    const watchUpload = inProduction || (["at_lab", "delivered"].includes(j.status) && !e?.upload_done_at);
    // While the job's team QA step is open, whatever else is finished.
    const qa = inProduction && !!opts.qa?.has(j.id);
    // While its QA or Team composites step is open: the board shows cut-outs from the first and composites from the second.
    const teams = inProduction && (qa || !!opts.teams?.has(j.id));
    if (!create && !watchImport && !watchUpload && !qa && !teams) continue;
    out.push({
      id: j.id,
      folder: j.nas_folder?.trim() || defaultFolderName(j.name, days[0] ?? null, opts.today),
      create,
      import: watchImport,
      upload: watchUpload,
      qa,
      teams,
    });
  }
  return out;
}

const Count = z.number().int().min(0).max(10_000_000);
const FolderName = z.string().min(1).max(200).refine((s) => !/[/:]/.test(s) && !s.startsWith("."), "not a folder name");

/** A folder in the NAS copy: every file in it and below, and the same for each folder directly inside it. */
const NasPart = z.object({
  name: FolderName,
  files: Count,
  subs: z.array(z.object({ name: FolderName, files: Count })).max(30).optional(),
});
export type NasPart = z.infer<typeof NasPart>;

export const HelperReport = z.object({
  version: z.string().max(40),
  photo_import_found: z.boolean(),
  nas_mounted: z.boolean(),
  problem: z.string().max(500).nullable().optional(),
  jobs: z
    .array(
      z.object({
        id: z.uuid(),
        folder: FolderName,
        created: z.boolean().optional(),
        import: z
          .object({
            exists: z.boolean(),
            parts: z.array(z.object({ name: FolderName, images: Count })).max(50),
            session_exists: z.boolean(),
            session_images: Count,
          })
          .nullable()
          .optional(),
        upload: z
          .object({
            exists: z.boolean(),
            images: Count,
            receipt: z.boolean(),
            // From helper 1.1.0: the NAS session's originals and FINAL JPEGS.
            session_exists: z.boolean().optional(),
            session_images: Count.optional(),
            final_images: Count.optional(),
            // From helper 1.7.0: the other folders in the NAS copy (TEAMS, MAKEUPS and so on), with the folders inside each.
            parts: z.array(NasPart).max(50).optional(),
          })
          .nullable()
          .optional(),
      }),
    )
    .max(500),
});
export type HelperReport = z.infer<typeof HelperReport>;

export type Evidence = {
  import_parts: { name: string; images: number }[];
  import_images: number;
  import_images_max: number;
  session_exists?: boolean;
  session_images: number;
  /** The most originals ever seen in the PHOTO IMPORT session (0 until one is seen). */
  session_images_max?: number;
  upload_exists: boolean | null;
  upload_images: number | null;
  /** The NAS copy's Capture One session and its originals; null from helpers before 1.1.0. */
  nas_session_exists?: boolean | null;
  nas_session_images?: number | null;
};

/**
 * Import is done when the job's Capture One session in PHOTO IMPORT holds
 * images: imports land straight in the session through Capture One's import
 * tool (Josh, 2026-11-30). The folders beside it (FINAL JPEGS, TEAMS and so
 * on) do not count. A job folder with no session falls back to part folders:
 * as many holding images as photographers were booked (at least one). Upload
 * is done when the NAS copy's session holds at least as many
 * originals as were ever seen in the PHOTO IMPORT session, and some (Josh,
 * 2026-11-30: session to session, since FINAL JPEGS and TEAMS sit beside the
 * session in both places). When no PHOTO IMPORT session was ever seen with
 * images, the most images seen in the whole PHOTO IMPORT folder is the bar.
 * When the NAS copy has no session (or the helper is older than 1.1.0), the
 * whole NAS folder is compared instead.
 */
export function evidenceDone(e: Evidence, photographers: number): { importDone: boolean; uploadDone: boolean } {
  const filled = e.import_parts.filter((p) => p.images > 0).length;
  const importDone = e.session_exists
    ? e.session_images > 0
    : e.import_parts.length
      ? filled >= Math.max(1, photographers)
      : e.session_images > 0;
  const sessionBar = e.session_images_max ?? 0;
  const [onNas, bar] = e.nas_session_exists
    ? [e.nas_session_images ?? 0, sessionBar > 0 ? sessionBar : e.import_images_max]
    : [e.upload_images ?? 0, e.import_images_max];
  const uploadDone = !!e.upload_exists && onNas > 0 && onNas >= bar;
  return { importDone, uploadDone };
}

/** A line for the board and the job page. */
export function evidenceLine(e: { import_done_at: string | null; upload_done_at: string | null; import_images: number; upload_images: number | null } | null): string {
  if (!e) return "No report from the iMac yet";
  const parts = [
    e.import_done_at ? "Import done" : e.import_images ? `${e.import_images.toLocaleString("en-US")} images in PHOTO IMPORT` : "Nothing imported yet",
    e.upload_done_at ? "On the NAS" : e.upload_images ? `${e.upload_images.toLocaleString("en-US")} on the NAS` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

// The Teams board: one row per team of a job, for whoever builds the team
// composites. This file turns a Captura gallery into team counts, files the
// composite names the iMac helper saw under their teams, and words the
// result. No network and no database here; tested on its own.
//
// Captura's live responses differ a little from its published spec, so
// nothing here assumes a field is present.

import { z } from "zod";

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");

// _T, _T_2 from a second camera, or "_T 1" when Workflow de-duplicates a name.
const TEAM_POSE = /_T(_\d+)?( \d+)?\.\w+$/i;

export type RosterPerson = { name: string; type: "player" | "coach"; files: string[]; pose: boolean };
export type CapturaTeam = {
  name: string;
  group: string;
  players: number;
  coaches: number;
  /** Everyone with a team pose image: the number that belongs in the composite. */
  expected: number;
  noPose: string[];
  duplicates: string[];
  roster: RosterPerson[];
};

/**
 * A gallery's teams as the board counts them. Only people with photos count
 * (Josh, 2026-09-30), players and coaches apart; a team with nobody
 * photographed is left out. Two Captura teams with the same name are counted
 * as one, because their folder and their composite file would be one too.
 */
export function teamsFromGallery(gallery: unknown): CapturaTeam[] {
  const g = obj(gallery);
  const groupName = new Map<string, string>();
  for (const raw of arr(g.groups)) {
    const id = text(obj(raw).id);
    if (id) groupName.set(id, text(obj(raw).name));
  }
  const byName = new Map<string, { name: string; group: string; people: RosterPerson[] }>();
  for (const raw of arr(g.subjects)) {
    const s = obj(raw);
    const files = arr(s.images).map((i) => text(obj(i).filename)).sort();
    if (!arr(s.images).length) continue;
    const person: RosterPerson = {
      name: [text(s.firstName), text(s.lastName)].filter(Boolean).join(" ") || "(no name)",
      type: text(s.type).toLowerCase() === "player" ? "player" : "coach",
      files: files.filter(Boolean),
      pose: files.some((f) => TEAM_POSE.test(f)),
    };
    for (const gidRaw of arr(s.galleryGroups)) {
      const gid = text(gidRaw);
      const name = groupName.get(gid) || "Unknown team";
      const key = name.toLowerCase();
      const team = byName.get(key) ?? { name, group: gid, people: [] };
      team.people.push(person);
      byName.set(key, team);
    }
  }
  const teams: CapturaTeam[] = [];
  for (const t of byName.values()) {
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const p of t.people) {
      const k = p.name.toLowerCase();
      if (seen.has(k) && !duplicates.includes(p.name)) duplicates.push(p.name);
      seen.add(k);
    }
    const roster = [...t.people].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "player" ? -1 : 1));
    teams.push({
      name: t.name,
      group: t.group,
      players: t.people.filter((p) => p.type === "player").length,
      coaches: t.people.filter((p) => p.type !== "player").length,
      expected: t.people.filter((p) => p.pose).length,
      noPose: t.people.filter((p) => !p.pose).map((p) => p.name),
      duplicates,
      roster,
    });
  }
  return teams.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
}

// ---------- what the helper reports ----------

const FileName = z.string().min(1).max(255).refine((s) => !/[/\\]/.test(s) && !s.startsWith("."), "not a file name");
const FolderName = z.string().min(1).max(200).refine((s) => !/[/:]/.test(s) && !s.startsWith("."), "not a folder name");

/** The helper's listing of one job's TEAMS/PNG folders and TEAMS/JPEG files. Names and counts only. */
export const HelperTeamsReport = z.object({
  version: z.string().max(40),
  job: z.object({
    id: z.uuid(),
    folder: FolderName,
    /** One per folder in TEAMS/PNG; null when there is no TEAMS/PNG at all. */
    teams: z.array(z.object({ name: FolderName, cutouts: z.number().int().min(0).max(100_000) })).max(2000).nullable(),
    /** Finished composites in TEAMS/JPEG that have stopped changing. */
    files: z.array(z.object({ name: FileName, saved_at: z.iso.datetime({ offset: true }) })).max(5000),
  }),
});
export type HelperTeamsReport = z.infer<typeof HelperTeamsReport>;

export type CompFile = { name: string; saved_at: string };

/** "u10 tigers" for "U10 Tigers.jpg" and "U10 Tigers_2.JPG": the team a composite file is named after. */
function teamOfFile(file: string, teams: Map<string, string>): string | null {
  const stem = file.replace(/\.jpe?g$/i, "").trim().toLowerCase();
  if (teams.has(stem)) return teams.get(stem)!;
  const split = stem.replace(/_\d+$/, "");
  return teams.get(split) ?? null;
}

/** Files each composite under its team by name. A name that fits no team is never guessed at. */
export function fileTeams(teamNames: string[], files: CompFile[]): { byTeam: Map<string, CompFile[]>; unmatched: CompFile[] } {
  const teams = new Map(teamNames.map((n) => [n.trim().toLowerCase(), n]));
  const byTeam = new Map<string, CompFile[]>();
  const unmatched: CompFile[] = [];
  const stem = (n: string) => n.replace(/\.jpe?g$/i, "").toLowerCase();
  // "Team" before "Team_2", whatever the extension's case.
  for (const f of [...files].sort((a, b) => (stem(a.name) < stem(b.name) ? -1 : stem(a.name) > stem(b.name) ? 1 : 0))) {
    const team = teamOfFile(f.name, teams);
    if (!team) unmatched.push(f);
    else byTeam.set(team, [...(byTeam.get(team) ?? []), f]);
  }
  return { byTeam, unmatched };
}

/** The team one composite file is named after, or null when it fits none. */
export function teamForFile(teamNames: string[], file: string): string | null {
  return teamOfFile(file, new Map(teamNames.map((n) => [n.trim().toLowerCase(), n])));
}

/**
 * Whether a helper listing takes a team's tick back: only a tick the platform
 * made itself (nobody's name on it), and only when the team's last composite
 * has left the folder. A person's tick is never undone for them.
 */
export function autoDoneLapses(row: { done_at: string | null; done_by: string | null; hadFiles: boolean }, filesNow: number): boolean {
  return !!row.done_at && !row.done_by && row.hadFiles && filesNow === 0;
}

/** The team whose name is nearest a stray file's, when one is near enough to be a typing slip. */
export function closestTeam(file: string, teamNames: string[]): string | null {
  const stem = file.replace(/\.jpe?g$/i, "").replace(/_\d+$/, "").trim().toLowerCase();
  let best: { name: string; d: number } | null = null;
  for (const name of teamNames) {
    const d = distance(stem, name.trim().toLowerCase());
    if (!best || d < best.d) best = { name, d };
  }
  return best && best.d > 0 && best.d <= Math.max(2, Math.floor(stem.length / 5)) ? best.name : null;
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 6) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

// ---------- words for the board ----------

export type CountState = "match" | "more" | "fewer" | "unknown";

/** Whether the cut-outs in the folder match the people Captura expects in the composite. */
export function countState(expected: number | null, cutouts: number | null): { state: CountState; label: string } {
  if (expected == null) return { state: "unknown", label: "Not in Captura" };
  if (cutouts == null) return { state: "unknown", label: "No PNG folder yet" };
  if (cutouts === expected) return { state: "match", label: "Counts match" };
  const n = Math.abs(cutouts - expected);
  return cutouts > expected
    ? { state: "more", label: `${n} more ${n === 1 ? "cut-out" : "cut-outs"} than expected` }
    : { state: "fewer", label: `${n} fewer ${n === 1 ? "cut-out" : "cut-outs"} than expected` };
}

export type BoardTeam = { expected: number | null; cutouts: number | null; files: unknown; done_at: string | null };
export type BoardSummary = { teams: number; done: number; saved: number; toCheck: number };

export function summarize(teams: BoardTeam[]): BoardSummary {
  let done = 0, saved = 0, toCheck = 0;
  for (const t of teams) {
    if (t.done_at) done++;
    if (arr(t.files).length) saved++;
    const s = countState(t.expected, t.cutouts).state;
    if (s === "more" || s === "fewer") toCheck++;
  }
  return { teams: teams.length, done, saved, toCheck };
}

/** "Teams 12 of 21, 2 to check" for a board card; null when the job has no teams yet. */
export function compLine(s: BoardSummary): string | null {
  if (!s.teams) return null;
  return `Teams ${s.done} of ${s.teams}${s.toCheck ? `, ${s.toCheck} to check` : ""}`;
}

/** The stored file list, read back safely. */
export function filesOf(v: unknown): CompFile[] {
  return arr(v)
    .map((f) => ({ name: text(obj(f).name), saved_at: text(obj(f).saved_at) }))
    .filter((f) => f.name);
}

export function namesOf(v: unknown): string[] {
  return arr(v).map(text).filter(Boolean);
}

// ---------- composite pictures ----------

export const COMP_IMAGE_BUCKET = "team-composites";
/** A 1,600 pixel JPEG is a few hundred KB; the request limit on the host is 4.5 MB. */
export const COMP_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const KEEP_DAYS_SETTING = "production.composite_keep_days";
export const KEEP_DAYS_DEFAULT = 30;
/** Pictures of a job that never closes out are removed this long after they were sent. */
export const KEEP_UNCLOSED_DAYS = 180;

/** Which jobs' pictures are due to go: closed out long enough ago, or sent very long ago. */
export function jobsToPurge(
  jobs: { id: string; closed_out_at: string | null }[],
  oldestUpload: Map<string, string>,
  keepDays: number,
  now: Date,
): string[] {
  const day = 86_400_000;
  return jobs
    .filter((j) => {
      if (j.closed_out_at) return now.getTime() - Date.parse(j.closed_out_at) > keepDays * day;
      const first = oldestUpload.get(j.id);
      return !!first && now.getTime() - Date.parse(first) > KEEP_UNCLOSED_DAYS * day;
    })
    .map((j) => j.id);
}

/** A composite's file name in TEAMS/JPEG: a plain .jpg name, never a path. */
export function isCompositeName(name: string) {
  return name.length <= 255 && /^[^/\\.][^/\\]*\.jpe?g$/i.test(name);
}

/** JPEG files begin FF D8 FF. Anything else is refused whatever it is called. */
export function isJpeg(bytes: Uint8Array) {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

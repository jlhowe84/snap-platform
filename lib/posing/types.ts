// What a posing sample picture may be, and the small rules the pages share.
// The bucket and the table enforce the same limits; this copy lets the page
// say no before uploading. No database here.

import { z } from "zod";

export const POSING_BUCKET = "posing-samples";
export const POSING_MAX_BYTES = 10 * 1024 * 1024;
/** Pictures are made no larger than this on their long side before upload, so they open fast on a phone. */
export const POSING_MAX_EDGE = 2000;

const BY_EXTENSION: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
export const POSING_MIMES = ["image/jpeg", "image/png", "image/webp"];
export const POSING_ACCEPT = "image/jpeg,image/png,image/webp";

/** Browsers report types unevenly, so the extension decides. */
export function posingMime(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return BY_EXTENSION[ext] ?? null;
}

/** "Baseball, softball ,," becomes ["Baseball", "softball"]: trimmed, no blanks, no repeats (letter case aside). */
export function sportsList(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(",")) {
    const s = raw.trim().replace(/\s+/g, " ").slice(0, 60);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, 20);
}

const blankToNull = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().max(max).nullable());

export const GalleryForm = z.object({
  name: z.string().trim().min(1).max(80),
  sports: z.preprocess((v) => sportsList(typeof v === "string" ? v : ""), z.array(z.string()).max(20)),
  active: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

export const SampleForm = z.object({ title: blankToNull(80), description: blankToNull(1000) });

/** What the job page's picker sends: match the sport, show none, or one gallery. */
export function readPosingChoice(value: unknown): { posing_off: boolean; posing_gallery_id: string | null } | null {
  if (value === "auto") return { posing_off: false, posing_gallery_id: null };
  if (value === "none") return { posing_off: true, posing_gallery_id: null };
  if (typeof value === "string" && z.uuid().safeParse(value).success) return { posing_off: false, posing_gallery_id: value };
  return null;
}

/** The picker's current value for a job. A pick that no longer exists reads as "match the sport". */
export function posingChoice(job: { posing_off: boolean; posing_gallery_id: string | null }, galleryIds: string[]): string {
  if (job.posing_off) return "none";
  return job.posing_gallery_id && galleryIds.includes(job.posing_gallery_id) ? job.posing_gallery_id : "auto";
}

export type PosingSample = { id: string; title: string | null; description: string | null; url: string | null };

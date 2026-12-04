import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { posingUrls } from "@/lib/posing/files";
import { GalleryForm } from "./forms";

export const metadata: Metadata = { title: "Posing samples" };

// The galleries of example poses the crew see on a photo day, one per sport.
// The office keeps them here; each job picks its gallery on the job page.
export default async function PosingPage() {
  await requireStaff(OFFICE_ROLES);
  const supabase = await createClient();
  const [{ data: galleries }, { data: samples }] = await Promise.all([
    supabase.from("posing_galleries").select("id, name, sports, active").order("name"),
    supabase.from("posing_samples").select("id, gallery_id, storage_path").order("position").order("created_at"),
  ]);
  // One cover picture per gallery: its first sample that has a picture.
  const cover = new Map<string, string>();
  for (const s of samples ?? []) if (s.storage_path && !cover.has(s.gallery_id)) cover.set(s.gallery_id, s.storage_path);
  const urls = await posingUrls([...cover.values()]);

  return (
    <>
      <PageHeader eyebrow="People" title="Posing samples" />
      <p className="mb-6 max-w-2xl text-sm text-muted">
        Example poses for the crew, one gallery per sport. A job shows the gallery for its sport on the crew&apos;s photo day
        page, unless the office picks another gallery or none on the job.
      </p>

      {galleries?.length ? (
        <ul className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {galleries.map((g) => {
            const mine = (samples ?? []).filter((s) => s.gallery_id === g.id);
            const withPicture = mine.filter((s) => s.storage_path).length;
            const url = urls.get(cover.get(g.id) ?? "");
            return (
              <li key={g.id}>
                <Link href={`/posing/${g.id}`} className="flex h-full gap-4 rounded-xl border border-line bg-surface p-4 hover:border-accent">
                  <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2 text-xs text-muted">
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      "No picture"
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-semibold uppercase tracking-wide [overflow-wrap:anywhere]">{g.name}</span>
                    <span className="mt-0.5 block text-sm text-muted">
                      {mine.length} sample{mine.length === 1 ? "" : "s"}
                      {mine.length > withPicture && `, ${mine.length - withPicture} waiting for a picture`}
                    </span>
                    <span className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{g.sports.join(", ") || "No sport: picked by hand only"}</span>
                    {!g.active && <span className="mt-1 block"><Pill>Off</Pill></span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mb-8"><Empty>No galleries yet. Add the first one below.</Empty></div>
      )}

      <Card title="Add a gallery" className="max-w-2xl">
        <GalleryForm />
      </Card>
    </>
  );
}

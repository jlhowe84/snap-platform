import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff, OFFICE_ROLES } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, Empty, PageHeader, Pill } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { SubmitButton } from "@/components/submit-button";
import { posingUrls } from "@/lib/posing/files";
import { moveSample, removeGallery, removeSample } from "../actions";
import { GalleryForm, PictureUpload, SampleWords } from "../forms";

export const metadata: Metadata = { title: "Posing gallery" };

const arrow = "min-h-10 rounded border border-line px-3 py-1 text-sm hover:border-accent hover:text-accent disabled:opacity-30 disabled:hover:border-line disabled:hover:text-inherit";
const quiet = "inline-flex min-h-10 items-center rounded-lg border border-line px-3 py-1 text-sm font-semibold hover:border-accent hover:text-accent";

// One gallery: its name and sports, and its samples in the order the crew swipe through them.
export default async function PosingGalleryPage({ params }: PageProps<"/posing/[id]">) {
  await requireStaff(OFFICE_ROLES);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const supabase = await createClient();
  const [{ data: gallery }, { data: samples }, { count: picked }] = await Promise.all([
    supabase.from("posing_galleries").select("id, name, sports, active").eq("id", id).maybeSingle(),
    supabase.from("posing_samples").select("id, title, description, storage_path").eq("gallery_id", id).order("position").order("created_at").order("id"),
    supabase.from("jobs").select("id", { count: "exact", head: true }).eq("posing_gallery_id", id),
  ]);
  if (!gallery) notFound();
  const list = samples ?? [];
  const urls = await posingUrls(list.map((s) => s.storage_path));

  return (
    <>
      <PageHeader eyebrow="Posing samples" title={gallery.name} back={{ href: "/posing", label: "Posing samples" }}>
        {!gallery.active && <Pill>Off</Pill>}
      </PageHeader>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3 [&>*]:min-w-0">
        <Card
          title={`Samples (${list.length})`}
          className="xl:col-span-2"
          action={<PictureUpload galleryId={gallery.id} labelText="Add pictures" className="inline-flex min-h-10 items-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110" />}
        >
          <p className="mb-4 text-sm text-muted">
            The crew swipe through these in this order. Add several pictures at once, then give each a short title and a
            description. JPG, PNG or WebP; large pictures are made smaller so they open fast on a phone.
          </p>
          {list.length ? (
            <ol className="divide-y divide-line">
              {list.map((s, i) => {
                const url = urls.get(s.storage_path ?? "");
                const name = s.title || `Sample ${i + 1}`;
                return (
                  <li key={s.id} className="grid grid-cols-1 gap-4 py-4 sm:grid-cols-[11rem_1fr]">
                    <div>
                      <div className="flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2 text-center text-xs text-muted sm:w-44">
                        {url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={name} className="h-full w-full object-contain" />
                        ) : (
                          <span className="p-3">{s.storage_path ? "The picture could not be loaded." : "Placeholder. No picture yet."}</span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <PictureUpload galleryId={gallery.id} sampleId={s.id} labelText={s.storage_path ? "Replace picture" : "Add picture"} className={quiet} />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{i + 1} of {list.length}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <form action={moveSample.bind(null, s.id, "up")}>
                            <SubmitButton disabled={i === 0} className={arrow} aria-label={`Move "${name}" earlier`}>↑</SubmitButton>
                          </form>
                          <form action={moveSample.bind(null, s.id, "down")}>
                            <SubmitButton disabled={i === list.length - 1} className={arrow} aria-label={`Move "${name}" later`}>↓</SubmitButton>
                          </form>
                          <form action={removeSample.bind(null, s.id)}>
                            <ConfirmButton ask={`Remove "${name}"?`} yes="Remove" className="min-h-10 px-2 text-sm text-muted underline-offset-2 hover:text-risk hover:underline">
                              Remove
                            </ConfirmButton>
                          </form>
                        </div>
                      </div>
                      <SampleWords key={`${s.id}:${s.title ?? ""}:${s.description ?? ""}`} sampleId={s.id} title={s.title} description={s.description} />
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Empty>No samples yet. Add pictures to start the gallery.</Empty>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Gallery">
            <GalleryForm gallery={gallery} />
          </Card>
          <Card title="Remove">
            <p className="mb-3 text-sm text-muted">
              Removes the gallery and its {list.length} sample{list.length === 1 ? "" : "s"} for good.
              {picked ? ` ${picked} job${picked === 1 ? " has" : "s have"} picked it by hand and will go back to matching the sport.` : ""} To stop using it
              without losing the pictures, untick &quot;In use&quot; instead.
            </p>
            <form action={removeGallery.bind(null, gallery.id)}>
              <ConfirmButton ask={`Remove the ${gallery.name} gallery and its pictures?`} yes="Remove" className="min-h-10 rounded-lg border border-line px-4 py-2 text-sm hover:border-risk hover:text-risk">
                Remove this gallery
              </ConfirmButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}

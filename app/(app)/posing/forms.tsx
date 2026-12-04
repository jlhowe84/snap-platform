"use client";

import { useActionState, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useToast, toast } from "@/components/toast";
import { POSING_ACCEPT, POSING_BUCKET, POSING_MAX_BYTES, posingMime } from "@/lib/posing/types";
import { shrinkPicture } from "@/lib/posing/resize";
import { addGallery, finishSampleUpload, saveGallery, saveSample, startSampleUpload, type PosingState } from "./actions";

const field = "mt-1 min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none sm:min-h-0";
const label = "block min-w-0 text-xs text-muted";
const primary = "min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0";

/** Add a gallery, or change one's name, sports and whether it is in use. */
export function GalleryForm({ gallery }: { gallery?: { id: string; name: string; sports: string[]; active: boolean } }) {
  const run = gallery ? saveGallery.bind(null, gallery.id) : addGallery;
  const [state, action, pending] = useActionState<PosingState, FormData>(run, null);
  useToast(state);
  return (
    <form action={action} className="space-y-3">
      <div className={"grid grid-cols-1 gap-3" + (gallery ? "" : " sm:grid-cols-2")}>
        <label className={label}>
          Gallery name
          <input name="name" required maxLength={80} defaultValue={gallery?.name ?? ""} placeholder="Baseball" className={field} />
        </label>
        <label className={label}>
          Used for these sports (separate with commas)
          <input name="sports" maxLength={400} defaultValue={gallery?.sports.join(", ") ?? ""} placeholder="Baseball, Softball, T-Ball" className={field} />
        </label>
      </div>
      {gallery && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={gallery.active} className="h-4 w-4 accent-[var(--accent)]" />
          In use
        </label>
      )}
      <p className="text-xs text-muted">
        A job shows this gallery to its crew when one of its sports is listed here, spelled the same as on the job.
        {!gallery && " Leave the sports empty to use the gallery name."}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={primary}>{pending ? "Saving…" : gallery ? "Save" : "Add gallery"}</button>
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
    </form>
  );
}

/** Sends pictures to a gallery: each becomes a new sample, or takes the place of one sample's picture. */
export function PictureUpload({ galleryId, sampleId, labelText, className }: { galleryId: string; sampleId?: string; labelText: string; className?: string }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function sendOne(file: File): Promise<string | null> {
    if (!posingMime(file.name)) return `${file.name}: use a JPG, PNG or WebP picture.`;
    const { blob, mime } = await shrinkPicture(file);
    if (blob.size > POSING_MAX_BYTES) return `${file.name}: over 10 MB.`;
    const start = await startSampleUpload(galleryId, { name: file.name, size: blob.size, mime });
    if (!start.ok) return `${file.name}: ${start.message}`;
    const { error } = await createClient().storage.from(POSING_BUCKET).uploadToSignedUrl(start.path, start.token, blob, { contentType: mime || posingMime(file.name)! });
    if (error) return `${file.name}: the upload was interrupted.`;
    const done = await finishSampleUpload(galleryId, start.path, sampleId ?? null);
    return done.ok ? null : `${file.name}: ${done.message}`;
  }

  async function send(files: FileList | null) {
    const list = [...(files ?? [])].slice(0, sampleId ? 1 : 30);
    if (!list.length || busy) return;
    const problems: string[] = [];
    for (const [n, file] of list.entries()) {
      setBusy(list.length > 1 ? `Uploading ${n + 1} of ${list.length}…` : "Uploading…");
      try {
        const problem = await sendOne(file);
        if (problem) problems.push(problem);
      } catch {
        problems.push(`${file.name}: the upload was interrupted.`);
      }
    }
    setBusy(null);
    if (input.current) input.current.value = "";
    const added = list.length - problems.length;
    if (added) toast(true, added === 1 ? "Picture saved." : `${added} pictures saved.`);
    if (problems.length) toast(false, problems.slice(0, 3).join(" "));
    router.refresh();
  }

  return (
    <>
      <input ref={input} id={id} type="file" accept={POSING_ACCEPT} multiple={!sampleId} className="sr-only" onChange={(e) => void send(e.target.files)} />
      <label htmlFor={id} className={(className ?? "") + " cursor-pointer" + (busy ? " pointer-events-none opacity-60" : "")} aria-live="polite">
        {busy ?? labelText}
      </label>
    </>
  );
}

/** The words that go with one sample. */
export function SampleWords({ sampleId, title, description }: { sampleId: string; title: string | null; description: string | null }) {
  const [state, action, pending] = useActionState<PosingState, FormData>(saveSample.bind(null, sampleId), null);
  useToast(state);
  return (
    <form action={action} className="space-y-2">
      <label className={label}>
        Title (optional)
        <input name="title" maxLength={80} defaultValue={title ?? ""} placeholder="Individual, knee down" className={field} />
      </label>
      <label className={label}>
        Description
        <textarea name="description" maxLength={1000} rows={3} defaultValue={description ?? ""} placeholder="What the crew should copy from this picture." className={field} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60 sm:min-h-0">
          {pending ? "Saving…" : "Save words"}
        </button>
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
    </form>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { GUIDE_BUCKET, GUIDE_MAX_BYTES, isGuideName, type GuideKind } from "@/lib/portal/guide-types";
import { finishGuideUpload, removePortalGuide, startGuideUpload } from "./actions";

/** Upload, replace or remove one of the PDFs that go out with every portal invite. */
export function PortalGuideForm({ kind, current }: { kind: GuideKind; current: { name: string; url: string | null; uploaded: string | null } | null }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [removing, startRemove] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(file: File | undefined) {
    if (!file || busy) return;
    if (!isGuideName(file.name)) return setNote({ ok: false, text: "The guide has to be a PDF." });
    if (file.size > GUIDE_MAX_BYTES) return setNote({ ok: false, text: "That file is over 5 MB." });
    setBusy(true);
    setNote(null);
    try {
      const start = await startGuideUpload(kind, { name: file.name, size: file.size });
      if (!start.ok) {
        setNote({ ok: false, text: start.message });
      } else {
        const { error } = await createClient().storage.from(GUIDE_BUCKET).uploadToSignedUrl(start.path, start.token, file, { contentType: "application/pdf" });
        if (error) {
          setNote({ ok: false, text: "The upload was interrupted. Try again." });
        } else {
          const done = await finishGuideUpload(kind, start.path);
          if (done) setNote({ ok: done.ok, text: done.message });
        }
      }
    } catch {
      setNote({ ok: false, text: "The upload was interrupted. Try again." });
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <div className="text-sm">
      {current ? (
        <p>
          On file:{" "}
          {current.url ? (
            <a href={current.url} className="font-semibold text-accent hover:underline">{current.name}</a>
          ) : (
            <span className="font-semibold">{current.name}</span>
          )}
          {current.uploaded && <span className="text-muted"> · added {current.uploaded}</span>}
        </p>
      ) : (
        <p className="text-muted">Not uploaded yet, so it is not attached.</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".pdf,application/pdf" className="sr-only" id={`guide-file-${kind}`} onChange={(e) => void send(e.target.files?.[0])} />
        <label
          htmlFor={`guide-file-${kind}`}
          className={`inline-block cursor-pointer rounded-lg border border-line px-4 py-2 font-semibold hover:bg-surface-2 ${busy ? "pointer-events-none opacity-60" : ""}`}
        >
          {busy ? "Uploading…" : current ? "Replace the PDF" : "Upload a PDF"}
        </label>
        {current && (
          <button
            type="button"
            disabled={removing || busy}
            onClick={() =>
              startRemove(async () => {
                const done = await removePortalGuide(kind);
                if (done) setNote({ ok: done.ok, text: done.message });
                router.refresh();
              })
            }
            className="text-muted underline-offset-2 hover:text-risk hover:underline disabled:opacity-60"
          >
            {removing ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">One PDF, up to 5 MB. A new upload takes the place of the old one.</p>
      {note && <p className={`mt-2 ${note.ok ? "text-ok" : "text-risk"}`} aria-live="polite">{note.text}</p>}
    </div>
  );
}

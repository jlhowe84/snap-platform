"use client";

import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LOGO_ACCEPT, LOGO_MAX_BYTES, logoMime } from "@/lib/logos/types";
import { confirmLogo, finishLogoUpload, startLogoUpload, type LogoState } from "./actions";

export function LogoUploader({ jobId, label }: { jobId: string; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(file: File | undefined) {
    if (!file || busy) return;
    if (file.size > LOGO_MAX_BYTES) return setNote({ ok: false, text: "That file is over 10 MB." });
    if (!logoMime(file.name)) return setNote({ ok: false, text: "We can take PNG, JPG, WebP, SVG or PDF files." });
    setBusy(true);
    setNote(null);
    try {
      const start = await startLogoUpload(jobId, { name: file.name, size: file.size });
      if (!start.ok) {
        setNote({ ok: false, text: start.message });
      } else {
        const { error } = await createClient().storage.from("league-logos").uploadToSignedUrl(start.path, start.token, file, { contentType: start.mime });
        if (error) {
          setNote({ ok: false, text: "The upload was interrupted. Try again." });
        } else {
          const done = await finishLogoUpload(jobId, start.path, file.name);
          setNote({ ok: done.ok, text: done.message });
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
    <div>
      <input ref={input} type="file" accept={LOGO_ACCEPT} className="sr-only" id="logo-file" onChange={(e) => void send(e.target.files?.[0])} />
      <label
        htmlFor="logo-file"
        className={`inline-block cursor-pointer rounded-lg border border-line px-4 py-2.5 text-base font-semibold hover:bg-surface-2 ${busy ? "pointer-events-none opacity-60" : ""}`}
      >
        {busy ? "Uploading…" : label}
      </label>
      <p className="mt-2 text-xs text-muted">PNG, JPG, WebP, SVG or PDF, up to 10 MB. The largest, sharpest version you have is best.</p>
      {note && <p className={`mt-2 text-sm ${note.ok ? "text-ok" : "text-risk"}`} aria-live="polite">{note.text}</p>}
    </div>
  );
}

export function ConfirmLogoButton({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<LogoState, FormData>(() => confirmLogo(jobId), null);
  return (
    <form action={action}>
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2.5 text-base font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
        {pending ? "Saving…" : "Yes, this is still our logo"}
      </button>
      {state && <p className={`mt-2 text-sm ${state.ok ? "text-ok" : "text-risk"}`} aria-live="polite">{state.message}</p>}
    </form>
  );
}

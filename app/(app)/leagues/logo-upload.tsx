"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LOGO_ACCEPT, LOGO_MAX_BYTES, logoMime } from "@/lib/logos/types";
import { finishOfficeLogoUpload, startOfficeLogoUpload } from "./logo-actions";

/** The office's logo upload for one league: a small button in the list, a fuller one on the league page. */
export function OfficeLogoUpload({ orgId, label, compact, hint }: { orgId: string; label: string; compact?: boolean; hint?: boolean }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(file: File | undefined) {
    if (!file || busy) return;
    if (file.size > LOGO_MAX_BYTES) return setNote({ ok: false, text: "Over 10 MB." });
    if (!logoMime(file.name)) return setNote({ ok: false, text: "Use PNG, JPG, WebP, SVG or PDF." });
    setBusy(true);
    setNote(null);
    try {
      const start = await startOfficeLogoUpload(orgId, { name: file.name, size: file.size });
      if (!start.ok) {
        setNote({ ok: false, text: start.message });
      } else {
        const { error } = await createClient().storage.from("league-logos").uploadToSignedUrl(start.path, start.token, file, { contentType: start.mime });
        if (error) {
          setNote({ ok: false, text: "The upload was interrupted. Try again." });
        } else {
          const done = await finishOfficeLogoUpload(orgId, start.path, file.name);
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
    <div className={compact ? "text-right" : ""}>
      <input ref={input} id={id} type="file" accept={LOGO_ACCEPT} className="sr-only" onChange={(e) => void send(e.target.files?.[0])} />
      <label
        htmlFor={id}
        className={
          (compact
            ? "inline-block cursor-pointer whitespace-nowrap rounded-md border border-line px-2 py-1 text-xs font-semibold hover:bg-surface"
            : "inline-block cursor-pointer rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-surface-2") +
          (busy ? " pointer-events-none opacity-60" : "")
        }
      >
        {busy ? "Uploading…" : label}
      </label>
      {hint && <p className="mt-2 text-xs text-muted">PNG, JPG, WebP, SVG or PDF, up to 10 MB. The league is still asked in its portal whether this is the logo to use.</p>}
      {note && (
        <p className={`mt-1 text-xs ${note.ok ? "text-ok" : "text-risk"}`} aria-live="polite">
          {note.text}
        </p>
      )}
    </div>
  );
}

"use client";

import { useId, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { OUTBOX_ACCEPT, OUTBOX_MAX_BYTES, OUTBOX_MAX_FILES, outboxMime, type OutboxFile } from "@/lib/support/outbox-types";
import { removeAttachment, startAttachment } from "./actions";

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Files to send with an email. Each one uploads as soon as it is picked and
 * waits on the server; the form carries only where each file waits.
 */
export function AttachFiles({ files, onChange }: { files: OutboxFile[]; onChange: (files: OutboxFile[]) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function add(list: FileList | null) {
    if (!list || busy) return;
    setBusy(true);
    setNote(null);
    let now = files;
    for (const file of Array.from(list)) {
      const total = now.reduce((n, f) => n + f.size, 0) + file.size;
      if (now.length >= OUTBOX_MAX_FILES) { setNote(`Attach ${OUTBOX_MAX_FILES} files at most.`); break; }
      if (!outboxMime(file.name)) { setNote(`${file.name} is a kind of file that cannot be sent from here.`); continue; }
      if (file.size === 0 || total > OUTBOX_MAX_BYTES) { setNote("Attachments can be 10 MB together at most."); continue; }
      try {
        const start = await startAttachment({ name: file.name, size: file.size });
        if (!start.ok) { setNote(start.message); continue; }
        const { error } = await createClient().storage.from("support-outbox").uploadToSignedUrl(start.path, start.token, file, { contentType: start.mime });
        if (error) { setNote(`${file.name} did not upload. Try again.`); continue; }
        now = [...now, { path: start.path, name: file.name, size: file.size }];
        onChange(now);
      } catch {
        setNote(`${file.name} did not upload. Try again.`);
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  function remove(path: string) {
    onChange(files.filter((f) => f.path !== path));
    void removeAttachment(path);
  }

  return (
    <div className="space-y-2">
      <input type="hidden" name="files" value={JSON.stringify(files.map((f) => ({ path: f.path, name: f.name })))} />
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.path} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-sm">
              <span className="max-w-56 truncate">{f.name}</span>
              <span className="text-xs text-muted">{size(f.size)}</span>
              <button type="button" onClick={() => remove(f.path)} aria-label={`Remove ${f.name}`} className="text-muted hover:text-risk">✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} id={id} type="file" multiple accept={OUTBOX_ACCEPT} className="sr-only" onChange={(e) => void add(e.target.files)} />
        <label htmlFor={id} className={"inline-block cursor-pointer rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent" + (busy ? " pointer-events-none opacity-60" : "")}>
          {busy ? "Uploading…" : "Attach files"}
        </label>
        <span className="text-xs text-muted">PDF, pictures, Word, Excel, CSV or text. 10 MB together.</span>
      </div>
      {note && <p role="alert" className="text-sm text-risk">{note}</p>}
    </div>
  );
}

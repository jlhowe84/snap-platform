"use client";

import { useActionState, useRef, useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { useToast } from "@/components/toast";
import { COPY_BLOCK_BODY_MAX, COPY_BLOCK_NAME_MAX, COPY_FIELDS, isHtml, sampleBlock, unknownFields } from "@/lib/production/copy-block";
import { addBlock, removeBlock, saveBlock, type BlockState } from "./actions";

const field = "rounded-lg border border-line bg-bg px-3 py-2 text-sm focus:border-accent focus:outline-none";
const label = "flex flex-col gap-1 text-xs text-muted";

// One form for both: editing a block (blockId) or adding one.
export function BlockForm({ blockId, name = "", body: saved = "", usedBy = 0 }: { blockId?: string; name?: string; body?: string; usedBy?: number }) {
  const adding = !blockId;
  const [state, action, pending] = useActionState<BlockState, FormData>(blockId ? saveBlock.bind(null, blockId) : addBlock, null);
  const [removed, remove] = useActionState<BlockState, FormData>(() => removeBlock(blockId ?? ""), null);
  useToast(state);
  useToast(removed);
  const [body, setBody] = useState(saved);
  const [preview, setPreview] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const html = isHtml(body);
  const unknown = unknownFields(body);

  // Puts a fill-in where the cursor is, or at the end.
  function insert(token: string) {
    const el = area.current;
    const at = el ? el.selectionStart : body.length;
    const end = el ? el.selectionEnd : body.length;
    setBody(body.slice(0, at) + token + body.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  }

  return (
    <div className="space-y-3">
      {/* After a block is added the form is remounted empty, ready for the next one. */}
      <form action={action} key={adding && state?.ok ? "added" : "form"} className="space-y-3">
        <label className={label}>
          Name
          <input name="name" required maxLength={COPY_BLOCK_NAME_MAX} defaultValue={name} className={field} placeholder="Gallery welcome message" />
        </label>
        <div>
          <p className="mb-1 text-xs text-muted">Fill-ins, filled from the job. Press one to put it in.</p>
          <ul className="flex flex-wrap gap-2">
            {COPY_FIELDS.map((f) => (
              <li key={f.token}>
                <button type="button" onClick={() => insert(f.token)} title={f.what} className="rounded-full border border-line px-3 py-1 font-mono text-xs hover:border-accent hover:text-accent">
                  {f.token}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <label className={label}>
          Wording, as plain text or HTML
          <textarea
            ref={area}
            name="body"
            required
            rows={14}
            maxLength={COPY_BLOCK_BODY_MAX}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            spellCheck={false}
            className={`${field} resize-y font-mono text-xs`}
          />
        </label>
        {unknown.length > 0 && (
          <p className="text-xs text-warn">
            {unknown.join(", ")} {unknown.length === 1 ? "is not a fill-in" : "are not fill-ins"} the platform knows, so {unknown.length === 1 ? "it" : "they"} will be copied as written.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
            {pending ? "Saving…" : adding ? "Add copy block" : "Save"}
          </button>
          <button type="button" onClick={() => setPreview((p) => !p)} aria-pressed={preview} className="rounded-lg border border-line px-3 py-2 text-sm hover:border-accent hover:text-accent">
            {preview ? "Hide preview" : "Preview with sample details"}
          </button>
          {state && <p role="status" className={state.ok ? "text-sm text-ok" : "text-sm text-risk"}>{state.message}</p>}
        </div>
      </form>
      {preview &&
        (html ? (
          // Shown in a sealed frame: no scripts, no access to this page.
          <iframe title="Preview" sandbox="" srcDoc={sampleBlock(body)} className="h-64 w-full rounded border border-line bg-white" />
        ) : (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-bg px-3 py-2 text-sm">{sampleBlock(body)}</pre>
        ))}
      {!adding && (
        <form action={remove}>
          <ConfirmButton
            ask={usedBy ? `Remove this copy block? ${usedBy} ${usedBy === 1 ? "step shows" : "steps show"} it and will show nothing.` : "Remove this copy block?"}
            className="text-xs text-muted hover:text-risk"
          >
            Remove this copy block
          </ConfirmButton>
        </form>
      )}
    </div>
  );
}

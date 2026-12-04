"use client";

import { useActionState, useRef, useState } from "react";
import { useToast } from "@/components/toast";
import { ConfirmButton } from "@/components/confirm-button";
import { messageDef, sampleWords } from "@/lib/messages/catalog";
import { TEXT_BODY_MAX, TEXT_ENDING, droppedCharacters, fillText, longestText, textLimit, textOpening, textProblem, textStats } from "@/lib/messages/texts";
import { resetMessage, saveMessage, type MessageState } from "./actions";

const field = "w-full min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none";
const label = "block text-xs font-medium text-muted";
const fixed = "rounded-lg border border-dashed border-line bg-bg px-3 py-2 text-sm text-muted";

/** One crew text: the wording between the fixed opening and ending, its fields, its length and how it reads. */
export function TextForm({ messageKey, company, body, edited }: { messageKey: string; company: string | null; body: string; edited: boolean }) {
  const def = messageDef(messageKey)!;
  const [b, setB] = useState(body);
  const [saved, save, saving] = useActionState<MessageState, FormData>(saveMessage.bind(null, messageKey), null);
  const [reset, doReset] = useActionState<MessageState>(() => resetMessage(messageKey), null);
  useToast(saved);
  useToast(reset);
  const area = useRef<HTMLTextAreaElement>(null);

  // Put a field where the cursor is in the wording.
  function insert(name: string) {
    const el = area.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [b.length, b.length];
    setB(b.slice(0, at[0]) + `{${name}}` + b.slice(at[1]));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at[0] + name.length + 2, at[0] + name.length + 2);
    });
  }

  const problem = textProblem(def, company, b);
  const preview = fillText(company, b, sampleWords(def));
  const stats = textStats(preview);
  const longest = textStats(longestText(def, company, b)).length;
  const limit = textLimit(def, company);
  const dropped = droppedCharacters(b);
  const changed = b.trim() !== body.trim();

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 [&>*]:min-w-0">
      <section className="rounded-xl border border-line bg-surface p-5">
        <form action={save} className="space-y-4">
          <div>
            <p className={label}>Every text starts with</p>
            <p className={fixed + " mt-1"}>{textOpening(company)}</p>
          </div>
          <label className={label}>
            Your wording
            <textarea ref={area} name="body" value={b} onChange={(e) => setB(e.target.value)} rows={5} maxLength={TEXT_BODY_MAX} className={field + " mt-1 leading-relaxed"} />
          </label>
          <div>
            <p className={label}>And ends with</p>
            <p className={fixed + " mt-1"}>{TEXT_ENDING}</p>
            <p className="mt-2 text-xs text-muted">
              The opening and the ending are on every text and cannot be changed here. Phone carriers expect a text to name who it is from and say how to stop.
            </p>
          </div>
          <div>
            <p className={label}>Fields you can use. Tap one to add it to the wording.</p>
            <ul className="mt-2 space-y-1.5">
              {def.fields.map((x) => (
                <li key={x.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                  <button
                    type="button"
                    onClick={() => insert(x.name)}
                    className="min-h-12 rounded-md border border-line px-2 font-mono text-xs hover:border-accent hover:text-accent sm:min-h-0 sm:py-1"
                  >
                    {`{${x.name}}`}
                  </button>
                  <span className="min-w-0 text-muted">
                    {x.what}
                    {x.required ? ". Must stay in the text" : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">A field with nothing to show is left out, along with the comma before it.</p>
          </div>
          {dropped.length > 0 && (
            <p className="text-sm text-warn">
              A text carries plain characters only, so {dropped.length === 1 ? "this is" : "these are"} left out when it is sent: {dropped.join(" ")}
            </p>
          )}
          {problem && <p className="text-sm text-risk">{problem}</p>}
          {!problem && saved && !saved.ok && <p className="text-sm text-risk">{saved.message}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              disabled={saving || !!problem || !changed}
              className="min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0"
            >
              {saving ? "Saving…" : "Save wording"}
            </button>
            {changed && (
              <button
                type="button"
                onClick={() => setB(body)}
                className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm hover:border-accent hover:text-accent sm:min-h-0"
              >
                Undo my changes
              </button>
            )}
          </div>
        </form>
        {edited && (
          <form action={doReset} className="mt-4 border-t border-line pt-4">
            <ConfirmButton
              ask="Go back to the original wording? Yours is thrown away."
              yes="Yes, use the original"
              className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm hover:border-risk hover:text-risk sm:min-h-0"
            >
              Use the original wording
            </ConfirmButton>
            {reset && !reset.ok && <p className="mt-2 text-sm text-risk">{reset.message}</p>}
          </form>
        )}
      </section>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold">How it reads</h2>
        <p className="mt-1 text-xs text-muted">Filled in with example details as you type. The real ones come from the shift.</p>
        <div className="mt-4 rounded-lg border border-line bg-bg p-4">
          <p className="max-w-sm rounded-2xl rounded-bl-sm border border-line bg-surface px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{preview}</p>
        </div>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-muted">This example</dt>
            <dd>
              {stats.length} characters, sent as {stats.texts === 1 ? "1 text" : `${stats.texts} texts`}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-muted">With the longest names</dt>
            <dd className={longest > limit ? "text-risk" : undefined}>
              {longest} of {limit} characters
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted">
          Up to 160 characters goes as one text. Longer wording is sent, and billed, as two. If a saved wording would ever run past two, the original
          wording is sent in its place.
        </p>
      </section>
    </div>
  );
}

"use client";

import { RichText, type RichTextHandle } from "@/components/rich-text";
import type { OutboxFile } from "@/lib/support/outbox-types";
import { AttachFiles } from "../attach";
import { useActionState, useRef, useState, useTransition } from "react";
import { useToast } from "@/components/toast";
import { addNote, closeConversation, draftReply, saveConversation, sendReply, type SupportState } from "../actions";
import { fillSavedReply, unfilledNotes } from "@/lib/support/saved";
import { SUPPORT_STATUSES, SUPPORT_STATUS_LABEL, type SupportStatus } from "@/lib/support/labels";

const field = "mt-1 w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm";
const label = "block text-xs font-semibold uppercase tracking-[0.14em] text-muted";

function Message({ state }: { state: SupportState }) {
  if (!state) return null;
  return (
    <p role="status" className={state.ok ? "text-sm text-muted" : "text-sm text-risk"}>
      {state.message}
    </p>
  );
}

export function WorkForm({
  id,
  status,
  assigneeId,
  category,
  categoryBy,
  people,
  categories,
}: {
  id: string;
  status: SupportStatus;
  assigneeId: string | null;
  category: string | null;
  categoryBy: string | null;
  people: { id: string; name: string }[];
  categories: string[];
}) {
  const [state, action, pending] = useActionState<SupportState, FormData>(saveConversation.bind(null, id), null);
  useToast(state);
  return (
    <form action={action} className="space-y-4">
      <label className={label}>
        Status
        <select key={String(status)} name="status" defaultValue={status} className={field}>
          {SUPPORT_STATUSES.map((s) => (
            <option key={s} value={s}>{SUPPORT_STATUS_LABEL[s]}</option>
          ))}
        </select>
      </label>
      <label className={label}>
        Assigned to
        <select key={String(assigneeId ?? "")} name="assignee" defaultValue={assigneeId ?? ""} className={field}>
          <option value="">Nobody yet</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <label className={label}>
        About
        <select key={String(category ?? "")} name="category" defaultValue={category ?? ""} className={field}>
          <option value="">Not filed yet</option>
          {/* A category from before the list changed stays selectable. */}
          {category && !categories.includes(category) && <option value={category}>{category}</option>}
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        {category && categoryBy === "ai" && (
          <span className="mt-1 block text-xs font-normal normal-case tracking-normal text-muted">Picked by AI. Change it if it is wrong.</span>
        )}
      </label>
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function NoteForm({ id, people }: { id: string; people: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<SupportState, FormData>(addNote.bind(null, id), null);
  const [who, setWho] = useState("");
  const [task, setTask] = useState(false);
  useToast(state);
  return (
    <form action={action} className="space-y-2">
      <label className={label}>
        Add a note for the team
        <textarea name="body" rows={3} maxLength={5000} required placeholder="Only staff see notes. The customer never does." className={field} />
      </label>
      {people.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <label className={label}>
            For
            <select name="for" value={who} onChange={(e) => setWho(e.target.value)} className={field}>
              <option value="">Everyone (nobody is told)</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          {who && (
            <label className="flex min-h-12 items-center gap-2 text-sm sm:min-h-9">
              <input type="checkbox" name="task" checked={task} onChange={(e) => setTask(e.target.checked)} />
              Make this a task for them
            </label>
          )}
          {who && task && (
            <label className={label}>
              Due (optional)
              <input type="date" name="due_on" className={field} />
            </label>
          )}
        </div>
      )}
      {who && <p className="text-xs text-muted">They get a notice with a link here. The conversation shows it is waiting on them until they answer.</p>}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60">
          {pending ? "Adding…" : "Add note"}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function ReplyForm({
  id,
  to,
  testMode,
  saved,
  customerName,
  myName,
  canDraft,
  signature,
  closed,
}: {
  id: string;
  /** The conversation is already closed, so the Close button is not offered. */
  closed: boolean;
  to: string | null;
  testMode: boolean;
  canDraft: boolean;
  /** The sender's signature, already cleaned, or empty. */
  signature: string;
  saved: { id: string; title: string; body: string }[];
  customerName: string | null;
  myName: string;
}) {
  // The text is kept here so a reply that fails to send is not lost.
  const [text, setText] = useState("");
  const [files, setFiles] = useState<OutboxFile[]>([]);
  const [state, action, pending] = useActionState<SupportState, FormData>(async (prev, form) => {
    const result = await sendReply(id, prev, form);
    if (result?.ok) {
      box.current?.clear();
      setFiles([]);
    }
    return result;
  }, null);
  const box = useRef<RichTextHandle>(null);
  const [closing, startClose] = useTransition();
  const [closeNote, setCloseNote] = useState<SupportState>(null);
  const [drafting, startDraft] = useTransition();
  const [draftNote, setDraftNote] = useState<SupportState>(null);
  const [found, setFound] = useState<string[]>([]);

  function draft() {
    setDraftNote(null);
    setFound([]);
    startDraft(async () => {
      const result = await draftReply(id);
      if (!result.ok) {
        setDraftNote(result);
        return;
      }
      // What the person already typed is kept above the draft.
      box.current?.append(result.draft);
      setFound(result.found);
      setDraftNote({ ok: true, message: "Draft added. Read it, fix anything in [brackets], then send." });
      box.current?.focus();
    });
  }

  function insert(savedId: string) {
    const reply = saved.find((r) => r.id === savedId);
    if (!reply) return;
    const filled = fillSavedReply(reply.body, { customerName, myName, hasSignature: !!signature });
    box.current?.append(filled);
    box.current?.focus();
  }

  const notes = unfilledNotes(text);

  if (!to) return <p className="text-sm text-muted">This conversation has no address to reply to.</p>;
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className={label}>
          Reply to <span className="normal-case tracking-normal text-text">{to}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
        {canDraft && (
          <button
            type="button"
            onClick={draft}
            disabled={drafting}
            className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60"
          >
            {drafting ? "Drafting…" : "Draft a reply"}
          </button>
        )}
        {saved.length > 0 && (
          <select
            aria-label="Insert a saved reply"
            defaultValue=""
            onChange={(e) => {
              insert(e.target.value);
              e.target.value = "";
            }}
            className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-sm"
          >
            <option value="">Insert a saved reply…</option>
            {saved.map((r) => (
              <option key={r.id} value={r.id}>{r.title}</option>
            ))}
          </select>
        )}
        </div>
      </div>
      <Message state={draftNote} />
      {found.length > 0 && (
        <div className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Looked up in Captura for this draft</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
            {found.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <RichText ref={box} name="body" label="Reply" rows={8} onText={setText} signature={signature || undefined} />
      <AttachFiles files={files} onChange={setFiles} />
      {notes.length > 0 && (
        <p role="alert" className="rounded-lg border border-risk/40 bg-risk/5 px-3 py-2 text-sm">
          Fill in or remove before sending: <span className="font-semibold">{notes.join(", ")}</span>
        </p>
      )}
      {testMode && (
        <p className="rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          Test mode is on. Sending goes only to the test address and is kept here as a note. The customer gets nothing. Send & close still closes the conversation.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button name="after" value="waiting_customer" disabled={pending || notes.length > 0 || !text.trim()} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60">
          {pending ? "Sending…" : testMode ? "Send test" : "Send reply"}
        </button>
        <button name="after" value="closed" disabled={pending || notes.length > 0 || !text.trim()} className="rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60">
          {testMode ? "Send test & close" : "Send & close"}
        </button>
        {!closed && (
          <button
            type="button"
            disabled={pending || closing}
            onClick={() => {
              setCloseNote(null);
              startClose(async () => setCloseNote(await closeConversation(id)));
            }}
            className="rounded-lg border border-line px-4 py-2 text-sm font-semibold hover:border-accent hover:text-accent disabled:opacity-60"
          >
            {closing ? "Closing…" : "Close"}
          </button>
        )}
        <Message state={closeNote ?? state} />
      </div>
    </form>
  );
}

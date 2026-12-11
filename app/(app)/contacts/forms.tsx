"use client";

import { useActionState, useState, type ReactNode } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { ContactPicker, type PickPerson } from "@/components/contact-picker";
import { useToast } from "@/components/toast";
import { CHANNELS, CHANNEL_LABEL } from "@/lib/leagues/edit";
import { createContact, deleteContact, mergeContact, saveContact, type BookState } from "./actions";

export type BookContact = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  roleTitle: string | null;
  preferredChannel: string | null;
  notes: string | null;
};

const field = "mt-1 min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none disabled:opacity-60 sm:min-h-0";
const label = "block min-w-0 text-xs text-muted";
const grid = "grid grid-cols-1 gap-3 sm:grid-cols-2";
const editLink = "flex min-h-12 items-center text-sm font-medium text-accent hover:underline sm:min-h-0";
const primary = "min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0";

function Fields({ person }: { person?: BookContact }) {
  return (
    <div className={grid}>
      <label className={label}>
        Name
        <input name="full_name" required minLength={2} maxLength={160} defaultValue={person?.fullName ?? ""} className={field} />
      </label>
      <label className={label}>
        Title
        <input name="role_title" maxLength={80} defaultValue={person?.roleTitle ?? ""} placeholder="League president" className={field} />
      </label>
      <label className={label}>
        Email (separate several with commas)
        <input name="email" maxLength={400} defaultValue={person?.email ?? ""} className={field} />
      </label>
      <label className={label}>
        Phone
        <input name="phone" maxLength={40} defaultValue={person?.phone ?? ""} className={field} />
      </label>
      <label className={label}>
        Best way to reach them
        <select name="preferred_channel" defaultValue={person?.preferredChannel ?? ""} className={field}>
          <option value="">Not set</option>
          {CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
        </select>
      </label>
      <label className={label + " sm:col-span-2"}>
        Notes
        <textarea name="notes" rows={4} maxLength={4000} defaultValue={person?.notes ?? ""} className={field} />
      </label>
    </div>
  );
}

export function NewContactForm() {
  const [state, action, pending] = useActionState<BookState, FormData>(createContact, null);
  useToast(state);
  const clash = !!state && !state.ok && state.message.includes("already in the contact book");
  return (
    <form action={action}>
      <Fields />
      {clash && (
        <label className="mt-3 flex min-h-12 items-center gap-2 text-sm sm:min-h-0">
          <input type="checkbox" name="allow_same" />
          Save anyway: this is a different person who shares that address
        </label>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button disabled={pending} className={primary}>{pending ? "Saving…" : "Save contact"}</button>
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
      <p className="mt-3 text-xs text-muted">Add them to a league from the league&rsquo;s page, and to a job from the job&rsquo;s Contacts card.</p>
    </form>
  );
}

/** The Details card: the facts as read, and the same facts as a form. */
export function ContactEditor({ person, children }: { person: BookContact; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<BookState, FormData>(async (prev, form) => {
    const result = await saveContact(person.id, prev, form);
    if (result?.ok) setOpen(false);
    return result;
  }, null);
  useToast(state);
  if (!open) {
    return (
      <>
        {children}
        <button type="button" onClick={() => setOpen(true)} className={editLink + " mt-3"}>Edit details</button>
      </>
    );
  }
  return (
    <form action={action}>
      <Fields person={person} />
      <p className="mt-2 text-xs text-muted">These details change everywhere this person is listed.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button disabled={pending} className={primary}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={pending} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm hover:border-accent sm:min-h-0">
          Cancel
        </button>
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
    </form>
  );
}

/** One possible duplicate, with the button that folds it into this person. */
export function MergeTwin({ keepId, keepName, twin }: { keepId: string; keepName: string; twin: { id: string; name: string } }) {
  const [state, action] = useActionState<BookState, FormData>(mergeContact.bind(null, keepId), null);
  useToast(state);
  return (
    <form action={action}>
      <input type="hidden" name="contact_id" value={twin.id} />
      <ConfirmButton
        ask={`Merge ${twin.name} into ${keepName}? Their leagues, jobs and portal links move here and that record is removed. This cannot be undone.`}
        yes="Merge"
        className={editLink}
      >
        Merge into this record
      </ConfirmButton>
      {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
    </form>
  );
}

/** Merging a record the duplicate finder did not catch: found by typing. */
export function MergeAnother({ keepId, keepName, people }: { keepId: string; keepName: string; people: PickPerson[] }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<BookState, FormData>(async (prev, form) => {
    const result = await mergeContact(keepId, prev, form);
    if (result?.ok) setOpen(false);
    return result;
  }, null);
  useToast(state);
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className={editLink}>Merge another record into this one</button>;
  }
  return (
    <form action={action} className="mt-3 border-t border-line pt-4">
      <p className="mb-2 text-sm">Find the other record of {keepName}. Everything it is linked to moves here and it is removed.</p>
      <ContactPicker people={people} placeholder="Type the other record's name or email" />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ConfirmButton ask={`Merge the picked record into ${keepName}? This cannot be undone.`} yes="Merge" className={primary}>
          Merge
        </ConfirmButton>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm hover:border-accent sm:min-h-0">
          Cancel
        </button>
        {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
      </div>
    </form>
  );
}

export function DeleteContact({ id, name }: { id: string; name: string }) {
  const [state, action] = useActionState<BookState, FormData>(() => deleteContact(id), null);
  useToast(state);
  return (
    <form action={action}>
      <ConfirmButton ask={`Delete ${name} from the contact book? This cannot be undone.`} yes="Delete" className="flex min-h-12 items-center text-sm text-muted hover:text-risk sm:min-h-0">
        Delete this contact
      </ConfirmButton>
      {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
    </form>
  );
}

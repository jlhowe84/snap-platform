"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { ContactPicker, type PickPerson } from "@/components/contact-picker";
import { useToast } from "@/components/toast";
import { Empty, Pill } from "@/components/ui";
import { JOB_ROLES, roleLabel } from "@/lib/contacts/edit";
import { addExistingContact, addLeagueMain, addNewContact, removeJobContact, saveJobContact, type ContactState } from "./contact-actions";

export type JobContact = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  isPrimary: boolean;
  getsEmail: boolean;
};

const field = "mt-1 min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none disabled:opacity-60 sm:min-h-0";
const label = "block min-w-0 text-xs text-muted";
const grid = "grid grid-cols-1 gap-3 sm:grid-cols-2";
const editLink = "flex min-h-12 items-center text-sm font-medium text-accent hover:underline sm:min-h-0";
const tickRow = "flex min-h-12 items-center gap-2 text-sm sm:min-h-0";

function useEditor(save: (prev: ContactState, form: FormData) => Promise<ContactState>) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ContactState, FormData>(async (prev, form) => {
    const result = await save(prev, form);
    if (result?.ok) setOpen(false);
    return result;
  }, null);
  useToast(state);
  return { open, setOpen, state, action, pending };
}

function Buttons({ pending, onCancel, state, save = "Save" }: { pending: boolean; onCancel: () => void; state: ContactState; save?: string }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button disabled={pending} className="min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0">
        {pending ? "Saving…" : save}
      </button>
      <button type="button" onClick={onCancel} disabled={pending} className="min-h-12 rounded-lg border border-line px-4 py-2 text-sm hover:border-accent sm:min-h-0">
        Cancel
      </button>
      {state && !state.ok && <p className="text-sm text-risk">{state.message}</p>}
    </div>
  );
}

/** Role, main contact and the email switch: a person's place on this job. */
function PlaceFields({ person, first }: { person?: JobContact; first?: boolean }) {
  const known = person && (JOB_ROLES as readonly string[]).includes(person.role);
  return (
    <>
      <label className={label}>
        Role on this job
        <select name="role" defaultValue={known ? person.role : person ? "other" : "coordinator"} className={field}>
          {JOB_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
        </select>
      </label>
      <div className="sm:mt-4">
        <label className={tickRow}>
          <input type="checkbox" name="is_primary" defaultChecked={person?.isPrimary ?? first ?? false} />
          Main contact for this job
        </label>
        <label className={tickRow}>
          <input type="checkbox" name="gets_email" defaultChecked={person?.getsEmail ?? true} />
          Gets this job&rsquo;s emails
        </label>
      </div>
    </>
  );
}

function PersonFields({ person }: { person?: JobContact }) {
  return (
    <>
      <label className={label}>
        Name
        <input name="full_name" required minLength={2} maxLength={160} defaultValue={person?.fullName ?? ""} className={field} />
      </label>
      <label className={label}>
        Email
        <input name="email" maxLength={400} defaultValue={person?.email ?? ""} className={field} />
      </label>
      <label className={label}>
        Phone
        <input name="phone" maxLength={40} defaultValue={person?.phone ?? ""} className={field} />
      </label>
    </>
  );
}

function Line({ person }: { person: JobContact }) {
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 font-medium">
        <Link href={`/contacts/${person.id}`} className="hover:text-accent hover:underline">{person.fullName}</Link>
        {person.isPrimary && <Pill tone="accent">Main</Pill>}
        {!person.getsEmail && <Pill>No job emails</Pill>}
      </p>
      <p className="text-muted [overflow-wrap:anywhere]">{[roleLabel(person.role), person.email, person.phone].filter(Boolean).join(" · ")}</p>
    </>
  );
}

function Row({ jobId, person }: { jobId: string; person: JobContact }) {
  const { open, setOpen, state, action, pending } = useEditor(saveJobContact.bind(null, jobId, person.id));
  const [removed, remove] = useActionState<ContactState, FormData>(() => removeJobContact(jobId, person.id), null);
  useToast(removed);
  if (!open) {
    return (
      <li>
        <Line person={person} />
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" onClick={() => setOpen(true)} className={editLink}>Edit</button>
          <form action={remove}>
            <ConfirmButton ask={`Take ${person.fullName} off this job? They stay in the contact book.`} yes="Remove" className="flex min-h-12 items-center text-sm text-muted hover:text-risk sm:min-h-0">
              Remove
            </ConfirmButton>
          </form>
        </div>
        {removed && !removed.ok && <p className="text-sm text-risk">{removed.message}</p>}
      </li>
    );
  }
  return (
    <li>
      <form action={action}>
        <div className={grid}>
          <PersonFields person={person} />
          <PlaceFields person={person} />
        </div>
        <p className="mt-2 text-xs text-muted">The name, email and phone change everywhere this person is listed.</p>
        <Buttons pending={pending} onCancel={() => setOpen(false)} state={state} />
      </form>
    </li>
  );
}

function AddContact({ jobId, book, first }: { jobId: string; book: PickPerson[]; first: boolean }) {
  const [mode, setMode] = useState<"closed" | "book" | "new">("closed");
  const close = () => setMode("closed");
  const run = (save: (prev: ContactState, form: FormData) => Promise<ContactState>) => async (prev: ContactState, form: FormData) => {
    const result = await save(prev, form);
    if (result?.ok) close();
    return result;
  };
  const [bookState, bookAction, bookPending] = useActionState<ContactState, FormData>(run(addExistingContact.bind(null, jobId)), null);
  const [newState, newAction, newPending] = useActionState<ContactState, FormData>(run(addNewContact.bind(null, jobId)), null);
  useToast(bookState);
  useToast(newState);

  if (mode === "closed") {
    return <button type="button" onClick={() => setMode("book")} className={editLink + " mt-3"}>Add a contact</button>;
  }
  const tab = (m: "book" | "new", text: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      aria-pressed={mode === m}
      className={"min-h-9 rounded-full border px-3 py-1 text-sm " + (mode === m ? "border-accent bg-accent text-accent-ink" : "border-line text-muted hover:text-text")}
    >
      {text}
    </button>
  );
  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="mb-3 flex flex-wrap gap-2">
        {tab("book", "Someone in the contact book")}
        {tab("new", "A new person")}
      </div>
      {mode === "book" ? (
        <form action={bookAction}>
          <ContactPicker people={book} />
          <p className="mt-1 text-xs text-muted">This league&rsquo;s people come first.</p>
          <div className={grid + " mt-3"}>
            <PlaceFields first={first} />
          </div>
          <Buttons pending={bookPending} onCancel={close} state={bookState} save="Add to this job" />
        </form>
      ) : (
        <form action={newAction}>
          <div className={grid}>
            <PersonFields />
            <PlaceFields first={first} />
          </div>
          <p className="mt-2 text-xs text-muted">They are saved to the contact book and added to this job&rsquo;s league.</p>
          <Buttons pending={newPending} onCancel={close} state={newState} save="Add to this job" />
        </form>
      )}
    </div>
  );
}

/** The job page's Contacts card: who is on the job, and for the office, the tools to change that. */
export function JobContacts({
  jobId,
  contacts,
  book,
  leagueMain,
  canEdit,
}: {
  jobId: string;
  contacts: JobContact[];
  /** Everyone who could be added: the league's people first. Empty when the viewer cannot edit. */
  book: PickPerson[];
  /** The league's main contact by name, when the job has nobody yet. */
  leagueMain: string | null;
  canEdit: boolean;
}) {
  const [main, addMain, addingMain] = useActionState<ContactState, FormData>(() => addLeagueMain(jobId), null);
  useToast(main);
  return (
    <>
      {contacts.length ? (
        <ul className="space-y-3 text-sm">
          {contacts.map((c) => (canEdit ? <Row key={c.id} jobId={jobId} person={c} /> : <li key={c.id}><Line person={c} /></li>))}
        </ul>
      ) : (
        <>
          <Empty>No contacts on this job yet. Nobody receives its emails until one is added.</Empty>
          {canEdit && leagueMain && (
            <form action={addMain} className="mt-3">
              <button disabled={addingMain} className="min-h-12 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-110 disabled:opacity-60 sm:min-h-0">
                {addingMain ? "Adding…" : `Add ${leagueMain}, the league's main contact`}
              </button>
            </form>
          )}
        </>
      )}
      {canEdit && <AddContact jobId={jobId} book={book} first={contacts.length === 0} />}
    </>
  );
}

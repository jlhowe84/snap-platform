"use client";

import { useActionState, useState, type ReactNode } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { useToast } from "@/components/toast";
import { Pill } from "@/components/ui";
import type { Database } from "@/lib/database.types";
import { CHANNELS, CHANNEL_LABEL, ORG_TYPES, ORG_TYPE_LABEL, RELATIONSHIPS } from "@/lib/leagues/edit";
import { addPerson, endPerson, saveLeagueDetails, savePerson, type EditState } from "./edit-actions";

type Org = Database["public"]["Tables"]["organizations"]["Row"];

export type LeaguePerson = {
  linkId: string;
  role: string | null;
  isPrimary: boolean;
  fullName: string;
  email: string | null;
  phone: string | null;
  preferredChannel: string | null;
};

const field = "mt-1 min-h-12 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-text focus:border-accent focus:outline-none disabled:opacity-60 sm:min-h-0";
const label = "block min-w-0 text-xs text-muted";
const grid = "grid grid-cols-1 gap-3 sm:grid-cols-2";
const editLink = "flex min-h-12 items-center text-sm font-medium text-accent hover:underline sm:min-h-0";
const group = "mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-muted first:mt-0";

/** Runs a save action and closes the form when it worked. */
function useEditor(save: (prev: EditState, form: FormData) => Promise<EditState>) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<EditState, FormData>(async (prev, form) => {
    const result = await save(prev, form);
    if (result?.ok) setOpen(false);
    return result;
  }, null);
  useToast(state);
  return { open, setOpen, state, action, pending };
}

function Buttons({ pending, onCancel, state, save = "Save" }: { pending: boolean; onCancel: () => void; state: EditState; save?: string }) {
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

/** The About card: the facts as read, and the same facts as a form. */
export function LeagueDetailsEditor({ org, children }: { org: Org; children: ReactNode }) {
  const { open, setOpen, state, action, pending } = useEditor(saveLeagueDetails.bind(null, org.id));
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
      <p className={group}>League</p>
      <div className={grid}>
        <label className={label + " sm:col-span-2"}>
          League name
          <input name="name" required minLength={2} maxLength={160} defaultValue={org.name} className={field} />
        </label>
        <label className={label}>
          Short name
          <input name="short_name" maxLength={60} defaultValue={org.short_name ?? ""} className={field} />
        </label>
        <label className={label}>
          Type
          <select key={org.org_type} name="org_type" defaultValue={org.org_type} className={field}>
            {ORG_TYPES.map((t) => <option key={t} value={t}>{ORG_TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label className={label}>
          Relationship
          <input name="relationship" list="league-relationships" maxLength={60} defaultValue={org.relationship ?? ""} className={field} />
          <datalist id="league-relationships">
            {RELATIONSHIPS.map((r) => <option key={r} value={r} />)}
          </datalist>
        </label>
        <label className={label}>
          Active
          <select key={String(org.active)} name="active" defaultValue={org.active ? "yes" : "no"} className={field}>
            <option value="yes">Active</option>
            <option value="no">Inactive (hidden from the Leagues list)</option>
          </select>
        </label>
      </div>

      <p className={group}>About</p>
      <div className={grid}>
        <label className={label}>
          Sports (separate with commas)
          <input name="sports" maxLength={300} defaultValue={org.sports.join(", ")} placeholder="Baseball, Softball" className={field} />
        </label>
        <label className={label}>
          Seasons (separate with commas)
          <input name="seasons" maxLength={200} defaultValue={org.seasons.join(", ")} placeholder="Spring, Fall" className={field} />
        </label>
        <label className={label + " sm:col-span-2"}>
          Size
          <input name="size_note" maxLength={200} defaultValue={org.size_note ?? ""} placeholder="About 400 players, 35 teams" className={field} />
        </label>
        <label className={label + " sm:col-span-2"}>
          History and notes
          <textarea name="history" rows={4} maxLength={4000} defaultValue={org.history ?? ""} className={field} />
        </label>
      </div>

      <p className={group}>Reaching the league</p>
      <div className={grid}>
        <label className={label + " sm:col-span-2"}>
          Website
          <input name="website" maxLength={300} defaultValue={org.website ?? ""} placeholder="league.org" className={field} />
        </label>
        <label className={label}>
          League email
          <input name="email" type="email" maxLength={200} defaultValue={org.email ?? ""} className={field} />
        </label>
        <label className={label}>
          League phone
          <input name="phone" maxLength={40} defaultValue={org.phone ?? ""} className={field} />
        </label>
        <label className={label + " sm:col-span-2"}>
          Address
          <input name="address" maxLength={300} defaultValue={org.address ?? ""} className={field} />
        </label>
      </div>
      <Buttons pending={pending} onCancel={() => setOpen(false)} state={state} />
    </form>
  );
}

function PersonFields({ person }: { person?: LeaguePerson }) {
  return (
    <div className={grid}>
      <label className={label}>
        Name
        <input name="full_name" required minLength={2} maxLength={160} defaultValue={person?.fullName ?? ""} className={field} />
      </label>
      <label className={label}>
        Role at the league
        <input name="role" maxLength={80} defaultValue={person?.role ?? ""} placeholder="Coordinator" className={field} />
      </label>
      <label className={label}>
        Email
        <input name="email" type="email" maxLength={200} defaultValue={person?.email ?? ""} className={field} />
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
      <label className="flex min-h-12 items-center gap-2 text-sm sm:mt-5 sm:min-h-0">
        <input type="checkbox" name="is_primary" defaultChecked={person?.isPrimary ?? false} />
        Main contact for this league
      </label>
    </div>
  );
}

/** One person on the People card, with Edit and Remove beside them. */
export function PersonEditor({ orgId, person, children }: { orgId: string; person: LeaguePerson; children: ReactNode }) {
  const { open, setOpen, state, action, pending } = useEditor(savePerson.bind(null, orgId, person.linkId));
  const [removed, remove] = useActionState<EditState, FormData>(() => endPerson(orgId, person.linkId), null);
  useToast(removed);
  if (!open) {
    return (
      <>
        {children}
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" onClick={() => setOpen(true)} className={editLink}>Edit</button>
          <form action={remove}>
            <ConfirmButton ask={`Take ${person.fullName} off this league?`} yes="Remove" className="flex min-h-12 items-center text-sm text-muted hover:text-risk sm:min-h-0">
              Remove
            </ConfirmButton>
          </form>
        </div>
        {removed && !removed.ok && <p className="text-sm text-risk">{removed.message}</p>}
      </>
    );
  }
  return (
    <form action={action}>
      <p className="mb-2 font-medium">
        {person.fullName} {person.isPrimary && <Pill tone="accent">Primary</Pill>}
      </p>
      <PersonFields person={person} />
      <Buttons pending={pending} onCancel={() => setOpen(false)} state={state} />
    </form>
  );
}

export function AddPerson({ orgId }: { orgId: string }) {
  const { open, setOpen, state, action, pending } = useEditor(addPerson.bind(null, orgId));
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className={editLink + " mt-3"}>Add a person</button>;
  }
  return (
    <form action={action} className="mt-4 border-t border-line pt-4">
      <p className={group}>New person</p>
      <PersonFields />
      <Buttons pending={pending} onCancel={() => setOpen(false)} state={state} save="Add" />
    </form>
  );
}

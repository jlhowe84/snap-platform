// The assistant's controls in Settings: the pause switch and each action
// type's autonomy level. The database enforces who may change what (owner
// and admin pause, only the owner resumes or changes a level) and refuses a
// send while a pause is open. This file holds the wording and the small
// rules the screen needs.

export const LEVELS = [
  { level: 0, name: "Observe", hint: "Reports only. Nothing is drafted to send." },
  { level: 1, name: "Draft", hint: "A person reads, edits and sends each one." },
  { level: 2, name: "Batch approve", hint: "A person approves a whole batch in one click." },
  { level: 3, name: "Auto-send", hint: "Sends and reports after." },
  { level: 4, name: "Exceptions only", hint: "People see only what could not be classified." },
] as const;

/**
 * The highest level that can be chosen today. Nothing in the platform sends
 * without a person yet, so levels 3 and 4 are shown but cannot be picked.
 */
export const MAX_SELECTABLE_LEVEL = 2;

/** Approvals in a row with no edits before the spec lets a type earn auto-send. */
export const CLEAN_RUN_FOR_AUTO = 20;

export function levelName(level: number): string {
  return LEVELS.find((l) => l.level === level)?.name ?? `Level ${level}`;
}

/** Why a level cannot be saved for this kind of action, or null when it can. */
export function levelProblem(kind: string, level: number): string | null {
  if (!Number.isInteger(level) || level < 0 || level > 4) return "Pick a level from the list.";
  if (kind === "never") return "This action is on the never list. It can only be drafted and flagged.";
  if (kind === "read") return "Lookups are always allowed and have no level.";
  if (level > MAX_SELECTABLE_LEVEL) return "Auto-send is not switched on yet. Every send still goes through a person.";
  return null;
}

export type PauseRow = { id: string; action_type_key: string | null; reason: string | null; paused_at: string; lifted_at: string | null };

export type PauseState = {
  /** The open pause that stops everything, if there is one. */
  all: PauseRow | null;
  /** Open pauses on one action type, by key. */
  byKey: Map<string, PauseRow>;
};

/** Open pauses only. With several on the same scope, the oldest is the one shown. */
export function pauseState(rows: PauseRow[]): PauseState {
  const open = rows.filter((r) => !r.lifted_at).sort((a, b) => a.paused_at.localeCompare(b.paused_at));
  const byKey = new Map<string, PauseRow>();
  let all: PauseRow | null = null;
  for (const r of open) {
    if (r.action_type_key === null) all ??= r;
    else if (!byKey.has(r.action_type_key)) byKey.set(r.action_type_key, r);
  }
  return { all, byKey };
}

export function isPaused(state: PauseState, key: string): boolean {
  return !!state.all || state.byKey.has(key);
}

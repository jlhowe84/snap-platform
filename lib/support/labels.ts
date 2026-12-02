import type { Database } from "@/lib/database.types";
import type { Tone } from "@/components/ui";

export type SupportStatus = Database["public"]["Enums"]["support_status"];

export const SUPPORT_STATUSES: SupportStatus[] = ["new", "open", "waiting_customer", "waiting_lab", "closed"];

export const SUPPORT_STATUS_LABEL: Record<SupportStatus, string> = {
  new: "New",
  open: "Open",
  waiting_customer: "Waiting on customer",
  waiting_lab: "Waiting on lab",
  closed: "Closed",
};

export const SUPPORT_STATUS_TONE: Record<SupportStatus, Tone> = {
  new: "accent",
  open: "info",
  waiting_customer: "warn",
  waiting_lab: "warn",
  closed: "muted",
};

export function isSupportStatus(v: unknown): v is SupportStatus {
  return typeof v === "string" && (SUPPORT_STATUSES as string[]).includes(v);
}

// The lists on the support desk. "needs" is everything waiting on us.
export const SUPPORT_VIEWS = [
  { key: "needs", label: "Needs a reply", statuses: ["new", "open"] },
  { key: "mine", label: "Mine", statuses: ["new", "open", "waiting_customer", "waiting_lab"] },
  { key: "unassigned", label: "Unassigned", statuses: ["new", "open", "waiting_customer", "waiting_lab"] },
  { key: "waiting", label: "Waiting", statuses: ["waiting_customer", "waiting_lab"] },
  { key: "closed", label: "Closed", statuses: ["closed"] },
] as const satisfies readonly { key: string; label: string; statuses: readonly SupportStatus[] }[];

export type SupportViewKey = (typeof SUPPORT_VIEWS)[number]["key"];

export function supportView(key: string | undefined) {
  return SUPPORT_VIEWS.find((v) => v.key === key) ?? SUPPORT_VIEWS[0];
}

// The two desks inside Support. Planning is mail with a league about a photo
// day; customer support is everything else. Planning has no reply-time target.
export const SUPPORT_KINDS = [
  { key: "customer", label: "Customer support" },
  { key: "planning", label: "Planning" },
] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number]["key"];

export function isSupportKind(v: unknown): v is SupportKind {
  return v === "customer" || v === "planning";
}

/** The cookie that remembers which desk a person last had open, so Support opens there. */
export const SUPPORT_KIND_COOKIE = "support_kind";

/** The desk to show: the one asked for, else the one last used, else customer support. */
export function supportKind(asked: string | undefined, remembered?: string | undefined): SupportKind {
  if (isSupportKind(asked)) return asked;
  if (isSupportKind(remembered)) return remembered;
  return "customer";
}

/** The Support list address for a desk and list. */
export function supportHref(kind: SupportKind, view: string = "needs") {
  const q = new URLSearchParams({ kind });
  if (view !== "needs") q.set("view", view);
  return `/support?${q}`;
}

/** Who may work the support desk. The database enforces the same list. */
export const SUPPORT_ROLES = ["owner", "admin", "office", "support"] as const;

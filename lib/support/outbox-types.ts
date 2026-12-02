// Files a person attaches to an email they send from the desk. Shared by the
// browser and the server, so both apply the same limits.

/** All the files on one email together. Gmail and the form both stay well inside this. */
export const OUTBOX_MAX_BYTES = 10 * 1024 * 1024;
export const OUTBOX_MAX_FILES = 8;

export const OUTBOX_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  csv: "text/csv",
  txt: "text/plain",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
};
export const OUTBOX_ACCEPT = Object.keys(OUTBOX_TYPES).map((e) => `.${e}`).join(",");

/** The content type for a file name, from its ending alone, or null when it cannot be sent. */
export function outboxMime(name: string): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return OUTBOX_TYPES[ext] ?? null;
}

export type OutboxFile = { path: string; name: string; size: number };

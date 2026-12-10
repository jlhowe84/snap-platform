"use client";

import { HOST_OPEN_EVENT } from "../host/host-dock";

/** The way in to the brief host: opens the popup that lives in the app layout. */
export function BriefHost() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(HOST_OPEN_EVENT))}
      className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent"
    >
      Hear it from a host <span className="ml-1 text-xs font-normal text-muted">trial</span>
    </button>
  );
}

"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { DEFAULT_HOST_PERSONA, isHostPersona, type HostPersonaId } from "@/lib/brief/host";

// The call library only works in a browser and is large, so it loads when
// the owner opens the host, not with Owner home.
const BriefHostCall = dynamic(() => import("./brief-host-call"), {
  ssr: false,
  loading: () => <p className="text-sm text-muted" role="status">Loading the host</p>,
});

/** The way in to the brief host. Shown only when the host is connected. */
export function BriefHost() {
  const [persona, setPersona] = useState<HostPersonaId | null>(null);
  if (persona) return <BriefHostCall initialPersona={persona} />;
  const open = () => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem("snap.briefHost.persona");
    } catch {}
    setPersona(isHostPersona(saved) ? saved : DEFAULT_HOST_PERSONA);
  };
  return (
    <button type="button" onClick={open} className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent">
      Hear it from a host <span className="ml-1 text-xs font-normal text-muted">trial</span>
    </button>
  );
}

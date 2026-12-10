"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { DEFAULT_HOST_PERSONA, isHostPersona, type HostPersonaId } from "@/lib/brief/host";

/** Fired by any "Hear it from a host" button to open the popup. */
export const HOST_OPEN_EVENT = "snap:host-open";

// The call library only works in a browser and is large, so it loads when
// the owner opens the host, not with every page.
const HostCall = dynamic(() => import("./host-call"), { ssr: false });

/**
 * Where the host popup lives: in the app layout, so it stays put, call and
 * all, while the owner moves between pages. It shows nothing until opened.
 * Rendered only for an owner or admin, and only when the host is connected.
 */
export function HostDock() {
  const [persona, setPersona] = useState<HostPersonaId | null>(null);
  useEffect(() => {
    const open = () => {
      let saved: string | null = null;
      try {
        saved = window.localStorage.getItem("snap.briefHost.persona");
      } catch {}
      setPersona((p) => p ?? (isHostPersona(saved) ? saved : DEFAULT_HOST_PERSONA));
    };
    window.addEventListener(HOST_OPEN_EVENT, open);
    return () => window.removeEventListener(HOST_OPEN_EVENT, open);
  }, []);
  return persona ? <HostCall initialPersona={persona} onClose={() => setPersona(null)} /> : null;
}

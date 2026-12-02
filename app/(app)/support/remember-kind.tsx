"use client";

import { useEffect } from "react";
import { SUPPORT_KIND_COOKIE, type SupportKind } from "@/lib/support/labels";

/** Remembers the desk this person has open, so Support opens on it next time. Nothing else is stored. */
export function RememberKind({ kind }: { kind: SupportKind }) {
  useEffect(() => {
    document.cookie = `${SUPPORT_KIND_COOKIE}=${kind}; path=/; max-age=31536000; samesite=lax`;
  }, [kind]);
  return null;
}

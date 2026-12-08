"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { isTypingTarget, shortcutHref } from "@/lib/shortcuts";

const noop = () => () => {};

/** True on a Mac, false elsewhere, null until the page is running in a browser. */
export function useIsMac(): boolean | null {
  return useSyncExternalStore(
    noop,
    () => /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    () => null,
  );
}

/**
 * Listens for the page shortcuts (see lib/shortcuts.ts) and opens the page.
 * `hrefs` is this person's menu, so a key for a page they cannot open does
 * nothing. Keys pressed while typing are left alone.
 */
export function Shortcuts({ hrefs }: { hrefs: string[] }) {
  const router = useRouter();
  const mac = useIsMac();
  const allowed = hrefs.join(" ");

  useEffect(() => {
    if (mac === null) return;
    const list = allowed.split(" ");
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target as HTMLElement | null)) return;
      const href = shortcutHref(e, mac, list);
      if (!href) return;
      e.preventDefault();
      router.push(href);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, allowed, router]);

  return null;
}

/**
 * Keyboard shortcuts that jump to a main page.
 *
 * On a Mac the keys are Control and a letter, which browsers leave alone. On
 * Windows and Linux, Ctrl with J, D, P and S belongs to the browser
 * (downloads, bookmark, print, save), so there the keys are Ctrl, Alt and the
 * same letter.
 */
export const SHORTCUTS: { key: string; code: string; href: string }[] = [
  { key: "j", code: "KeyJ", href: "/jobs" },
  { key: "d", code: "KeyD", href: "/photo-days" },
  { key: "p", code: "KeyP", href: "/production" },
  { key: "m", code: "KeyM", href: "/support" },
  { key: "q", code: "KeyQ", href: "/queue" },
  { key: "s", code: "KeyS", href: "/staffing" },
  { key: ",", code: "Comma", href: "/settings" },
];

export type KeyPress = {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
};

/**
 * The page a key press asks for, or null. Only pages in `allowed` (the ones
 * this person's menu holds) can be reached.
 */
export function shortcutHref(e: KeyPress, mac: boolean, allowed: string[]): string | null {
  if (!e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return null;
  if (e.altKey !== !mac) return null;
  // With Alt held the letter can arrive as another character, so the physical
  // key is the fallback.
  const key = e.key.toLowerCase();
  const hit = SHORTCUTS.find((s) => s.key === key) ?? SHORTCUTS.find((s) => s.code === e.code);
  return hit && allowed.includes(hit.href) ? hit.href : null;
}

/** How the shortcut for a page reads, or null when the page has none. */
export function shortcutLabel(href: string, mac: boolean): string | null {
  const hit = SHORTCUTS.find((s) => s.href === href);
  if (!hit) return null;
  const key = hit.key.toUpperCase();
  return mac ? `Control+${key}` : `Ctrl+Alt+${key}`;
}

/** The short form shown beside a menu entry on a Mac. */
export function shortcutGlyph(href: string): string | null {
  const hit = SHORTCUTS.find((s) => s.href === href);
  return hit ? `⌃${hit.key.toUpperCase()}` : null;
}

/** True when the key press happened while typing somewhere. */
export function isTypingTarget(el: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes((el.tagName ?? "").toUpperCase());
}

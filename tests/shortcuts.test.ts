import { describe, expect, it } from "vitest";
import { SHORTCUTS, isTypingTarget, shortcutGlyph, shortcutHref, shortcutLabel } from "@/lib/shortcuts";

const press = (key: string, code: string, mods: Partial<Record<"ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "repeat", boolean>> = {}) => ({
  key,
  code,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});
const all = SHORTCUTS.map((s) => s.href);

describe("page shortcuts", () => {
  it("maps Control and each key to its page on a Mac", () => {
    const want: Record<string, string> = { j: "/jobs", d: "/photo-days", p: "/production", m: "/support", q: "/queue", s: "/staffing", ",": "/settings" };
    for (const s of SHORTCUTS) expect(shortcutHref(press(s.key, s.code, { ctrlKey: true }), true, all)).toBe(want[s.key]);
  });
  it("needs Ctrl and Alt off a Mac, so print and save stay with the browser", () => {
    expect(shortcutHref(press("p", "KeyP", { ctrlKey: true }), false, all)).toBeNull();
    expect(shortcutHref(press("p", "KeyP", { ctrlKey: true, altKey: true }), false, all)).toBe("/production");
    // Alt can change the character; the physical key still counts.
    expect(shortcutHref(press("π", "KeyP", { ctrlKey: true, altKey: true }), false, all)).toBe("/production");
  });
  it("ignores a plain letter, Command, Shift and a held key", () => {
    expect(shortcutHref(press("j", "KeyJ"), true, all)).toBeNull();
    expect(shortcutHref(press("j", "KeyJ", { metaKey: true }), true, all)).toBeNull();
    expect(shortcutHref(press("j", "KeyJ", { ctrlKey: true, metaKey: true }), true, all)).toBeNull();
    expect(shortcutHref(press("J", "KeyJ", { ctrlKey: true, shiftKey: true }), true, all)).toBeNull();
    expect(shortcutHref(press("j", "KeyJ", { ctrlKey: true, repeat: true }), true, all)).toBeNull();
    expect(shortcutHref(press("x", "KeyX", { ctrlKey: true }), true, all)).toBeNull();
  });
  it("does nothing for a page that is not in the person's menu", () => {
    expect(shortcutHref(press(",", "Comma", { ctrlKey: true }), true, ["/jobs", "/support"])).toBeNull();
    expect(shortcutHref(press("j", "KeyJ", { ctrlKey: true }), true, ["/jobs", "/support"])).toBe("/jobs");
  });
  it("words the shortcut for each kind of computer", () => {
    expect(shortcutLabel("/jobs", true)).toBe("Control+J");
    expect(shortcutLabel("/settings", false)).toBe("Ctrl+Alt+,");
    expect(shortcutGlyph("/support")).toBe("⌃M");
    expect(shortcutLabel("/leagues", true)).toBeNull();
  });
  it("knows when someone is typing", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "textarea" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BODY" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

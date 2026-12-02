import { describe, expect, it } from "vitest";
import { bodyPieces, safeHref } from "@/lib/support/display";

describe("showing an email body", () => {
  it("folds a written-out link behind its words", () => {
    const pieces = bodyPieces("Deals:\n\nDP Black Friday Deal (https://d62.example.com/Ctc/JC+113/abc-DEF_1 )\n\nMetal Prints");
    expect(pieces).toEqual([
      { text: "Deals:\n\n" },
      { text: "DP Black Friday Deal", href: "https://d62.example.com/Ctc/JC+113/abc-DEF_1" },
      { text: "\n\nMetal Prints" },
    ]);
  });

  it("names the site when a link has no words", () => {
    expect(bodyPieces("(https://www.shop.example.com/x)")).toEqual([{ text: "shop.example.com", href: "https://www.shop.example.com/x" }]);
  });

  it("links a bare address, shortens a long one, and leaves the full stop as text", () => {
    expect(bodyPieces("See https://snap.example/a.")).toEqual([
      { text: "See " },
      { text: "https://snap.example/a", href: "https://snap.example/a" },
      { text: "." },
    ]);
    const long = `https://t.example.com/${"x".repeat(80)}`;
    expect(bodyPieces(long)).toEqual([{ text: "t.example.com/…", href: long }]);
  });

  it("keeps ordinary brackets and text as they are", () => {
    expect(bodyPieces("My son (number 12) was absent.")).toEqual([{ text: "My son (number 12) was absent." }]);
  });

  it("drops image notes and never links anything but http", () => {
    expect(bodyPieces("[image: Logo]Hello")).toEqual([{ text: "Hello" }]);
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("https://localhost/x")).toBeNull();
    expect(bodyPieces("Click (javascript:alert(1))")).toEqual([{ text: "Click (javascript:alert(1))" }]);
  });
});

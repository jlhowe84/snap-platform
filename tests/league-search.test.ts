import { describe, expect, it } from "vitest";
import { matches, plain } from "@/app/(app)/leagues/league-search";

describe("league search", () => {
  const words = plain("Abington Raiders Football & Cheer Football Cheerleading Fall Customer");
  it("finds a league by any part of its name, in any order and case", () => {
    expect(matches(words, "raid")).toBe(true);
    expect(matches(words, "CHEER abington")).toBe(true);
    expect(matches(words, "  ")).toBe(true);
  });
  it("finds by sport and ignores punctuation and accents", () => {
    expect(matches(words, "football")).toBe(true);
    expect(matches(plain("St. Mary's Café League"), "st marys cafe")).toBe(true);
    expect(matches(words, "football and cheer")).toBe(true);
  });
  it("leaves out a league that misses a word", () => {
    expect(matches(words, "abington baseball")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { canDelete, deleteBlockers, listWords } from "@/lib/crew/remove";

const none = { shifts: 0, payLines: 0, responses: 0, texts: 0, signedIn: false };

describe("deleting a crew member", () => {
  it("is allowed only when nothing is behind the record", () => {
    expect(canDelete(none)).toBe(true);
    expect(canDelete({ ...none, shifts: 1 })).toBe(false);
    expect(canDelete({ ...none, payLines: 2 })).toBe(false);
    expect(canDelete({ ...none, responses: 1 })).toBe(false);
    expect(canDelete({ ...none, texts: 1 })).toBe(false);
    expect(canDelete({ ...none, signedIn: true })).toBe(false);
  });

  it("says what is in the way", () => {
    expect(deleteBlockers({ ...none, shifts: 3, payLines: 1, signedIn: true })).toEqual(["3 shifts", "1 pay line", "a sign-in"]);
    expect(listWords(["3 shifts", "1 pay line", "a sign-in"])).toBe("3 shifts, 1 pay line and a sign-in");
    expect(listWords(["1 shift"])).toBe("1 shift");
  });
});

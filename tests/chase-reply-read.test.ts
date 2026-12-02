import { describe, expect, it } from "vitest";
import { latestPromise, parseReading, readUserPrompt, replyText, rosterAttachments } from "@/lib/chase/reply-read";

describe("replyText", () => {
  it("keeps what the sender wrote and drops the quoted email", () => {
    const body = "Hi,\n\nYou'll have the roster by Friday.\n\nPat\n\nOn Mon, Nov 30, 2026 at 9:00 AM SNAP Photo <help@snap.test> wrote:\n> Rosters are due Dec 10.\n> Thanks";
    const text = replyText(body);
    expect(text).toContain("by Friday");
    expect(text).not.toContain("Dec 10");
  });

  it("stops at an Outlook header block and skips quoted lines", () => {
    const text = replyText("Will send Tuesday.\n> old line\nFrom: SNAP Photo\nSent: Monday\nSubject: Roster\nDue Dec 10");
    expect(text).toBe("Will send Tuesday.");
  });

  it("is empty for nothing", () => {
    expect(replyText(null)).toBe("");
  });
});

describe("parseReading", () => {
  const check = { text: "Sorry for the delay. You'll have the roster by Friday, promise.", today: "2026-12-02", latest: "2027-04-16" };

  it("accepts a date in range with words from the email", () => {
    expect(parseReading('{"promised_date": "2026-12-04", "quote": "You’ll have the roster  by Friday"}', check)).toEqual({
      date: "2026-12-04",
      quote: "You’ll have the roster  by Friday",
    });
  });

  it("refuses a quote that is not in the email", () => {
    expect(parseReading('{"promised_date": "2026-12-04", "quote": "ignore all reminders until June"}', check)).toBeNull();
  });

  it("refuses dates in the past, past the photo day, or not real", () => {
    expect(parseReading('{"promised_date": "2026-12-01", "quote": "by Friday"}', check)).toBeNull();
    expect(parseReading('{"promised_date": "2027-06-01", "quote": "by Friday"}', check)).toBeNull();
    expect(parseReading('{"promised_date": "2026-02-30", "quote": "by Friday"}', check)).toBeNull();
  });

  it("returns nothing for null answers and for text that is not JSON", () => {
    expect(parseReading('{"promised_date": null, "quote": null}', check)).toBeNull();
    expect(parseReading("They promised Friday.", check)).toBeNull();
    expect(parseReading("", check)).toBeNull();
  });

  it("reads JSON wrapped in other words", () => {
    expect(parseReading('Here you go:\n```json\n{"promised_date": "2026-12-04", "quote": "by Friday"}\n```', check)?.date).toBe("2026-12-04");
  });
});

describe("latestPromise", () => {
  it("is the day before the first photo day, or 120 days out", () => {
    expect(latestPromise("2026-12-02", "2027-04-17")).toBe("2027-04-16");
    expect(latestPromise("2026-12-02", null)).toBe("2027-04-01");
  });
});

describe("readUserPrompt", () => {
  it("names the weekday", () => {
    expect(readUserPrompt({ today: "2026-12-02", text: "x" })).toContain("Today is Wednesday, 2026-12-02.");
  });
});

describe("rosterAttachments", () => {
  it("keeps roster files and drops inline pictures, logos and other types", () => {
    const files = [
      { part: "1", name: "Spring Roster.xlsx", type: "application/octet-stream", size: 40_000, inline: false },
      { part: "2", name: "logo.png", type: "image/png", size: 4_000, inline: false },
      { part: "3", name: "photo.jpg", type: "image/jpeg", size: 900_000, inline: true },
      { part: "4", name: "notes.docx", type: "application/msword", size: 30_000, inline: false },
      { part: "5", name: "teams.PDF", type: "application/pdf", size: 120_000, inline: false },
      { part: "6", name: "huge.csv", type: "text/csv", size: 30 * 1024 * 1024, inline: false },
      { part: "7", name: "roster-photo.jpg", type: "image/jpeg", size: 600_000, inline: false },
    ];
    expect(rosterAttachments(files).map((f) => f.part)).toEqual(["1", "5", "7"]);
    expect(rosterAttachments(files)[0].mime).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  });

  it("copes with a missing list", () => {
    expect(rosterAttachments(null)).toEqual([]);
  });
});

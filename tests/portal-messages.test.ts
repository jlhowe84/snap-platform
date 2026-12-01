import { describe, expect, it } from "vitest";
import { MessageInput, jobsWaitingOnOffice, shapeThread, waitingOnOffice, type MessageRow } from "@/lib/portal/messages";

const row = (over: Partial<MessageRow> & { id: string; created_at: string }): MessageRow => ({
  author_id: null,
  author_kind: "staff",
  body: "hello",
  internal: false,
  ...over,
});

const rows: MessageRow[] = [
  row({ id: "3", created_at: "2026-12-03T10:00:00Z", author_kind: "coordinator", author_id: "c1", profiles: { full_name: "Pat Coach" } }),
  row({ id: "1", created_at: "2026-12-01T10:00:00Z", author_id: "s1", profiles: { full_name: "Alisa" } }),
  row({ id: "2", created_at: "2026-12-02T10:00:00Z", author_id: "s1", internal: true, profiles: { full_name: "Alisa" } }),
];

describe("shapeThread", () => {
  it("shows the oldest message first", () => {
    expect(shapeThread(rows, { id: "s2", staff: true, companyName: "SNAP" }).map((m) => m.id)).toEqual(["1", "2", "3"]);
  });

  it("never shows a coordinator an office-only note or a staff name", () => {
    const seen = shapeThread(rows, { id: "c1", staff: false, companyName: "SNAP" });
    expect(seen.map((m) => m.id)).toEqual(["1", "3"]);
    expect(seen[0].who).toBe("SNAP");
    expect(seen[1]).toMatchObject({ who: "You", mine: true, fromLeague: true });
  });

  it("shows staff who wrote each message", () => {
    const seen = shapeThread(rows, { id: "s1", staff: true, companyName: "SNAP" });
    expect(seen.map((m) => m.who)).toEqual(["You", "You", "Pat Coach"]);
    expect(shapeThread(rows, { id: "s2", staff: true, companyName: "SNAP" })[0].who).toBe("Alisa");
  });

  it("falls back to plain labels when a name cannot be read", () => {
    const anon = [row({ id: "9", created_at: "2026-12-01T00:00:00Z", author_kind: "coordinator", author_id: "c9" })];
    expect(shapeThread(anon, { id: "s1", staff: true, companyName: null })[0].who).toBe("League coordinator");
    expect(shapeThread([row({ id: "8", created_at: "2026-12-01T00:00:00Z", author_kind: "system" })], { id: "c1", staff: false, companyName: null })[0].who).toBe("The office");
  });
});

describe("waitingOnOffice", () => {
  it("is true only when the league spoke last in the shared thread", () => {
    expect(waitingOnOffice(rows)).toBe(true);
    expect(waitingOnOffice(rows.filter((r) => r.id !== "3"))).toBe(false);
    expect(waitingOnOffice([])).toBe(false);
  });

  it("ignores office-only notes written after the league's message", () => {
    const later = row({ id: "4", created_at: "2026-12-04T10:00:00Z", internal: true });
    expect(waitingOnOffice([...rows, later])).toBe(true);
  });
});

describe("jobsWaitingOnOffice", () => {
  it("lists jobs whose last message is the league's, longest waiting first", () => {
    const all = [
      { job_id: "a", author_kind: "coordinator", created_at: "2026-12-03T00:00:00Z" },
      { job_id: "a", author_kind: "staff", created_at: "2026-12-04T00:00:00Z" },
      { job_id: "b", author_kind: "coordinator", created_at: "2026-12-05T00:00:00Z" },
      { job_id: "c", author_kind: "staff", created_at: "2026-12-01T00:00:00Z" },
      { job_id: "c", author_kind: "coordinator", created_at: "2026-12-02T00:00:00Z" },
    ];
    expect(jobsWaitingOnOffice(all).map((r) => r.job_id)).toEqual(["c", "b"]);
  });
});

describe("MessageInput", () => {
  const jobId = "40000000-0000-4000-8000-0000000000a1";
  it("trims and refuses an empty or oversized message", () => {
    expect(MessageInput.parse({ jobId, body: "  hi  " }).body).toBe("hi");
    expect(MessageInput.safeParse({ jobId, body: "   " }).success).toBe(false);
    expect(MessageInput.safeParse({ jobId, body: "x".repeat(5001) }).success).toBe(false);
  });
});

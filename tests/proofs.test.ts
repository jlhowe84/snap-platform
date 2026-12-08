import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { messageDef, renderMessage, templateProblem } from "@/lib/messages/catalog";
import { daysSetting, ProofAnswer, proofCanAnswer, proofCanView, proofIsQuiet, ProofRequest, proofState, rosterOf, teamList } from "@/lib/production/proofs";

vi.mock("server-only", () => ({}));

const now = new Date("2026-12-10T12:00:00Z");
const base = { expires_at: "2026-12-22T12:00:00Z", revoked_at: null, decision: null, sent_at: "2026-12-08T12:00:00Z" };

describe("the state of a proof", () => {
  it("is open until answered, closed or ended", () => {
    expect(proofState(base, now)).toBe("open");
    expect(proofState({ ...base, decision: "approved" }, now)).toBe("approved");
    expect(proofState({ ...base, decision: "changes" }, now)).toBe("changes");
    expect(proofState({ ...base, revoked_at: "2026-12-09T00:00:00Z" }, now)).toBe("revoked");
    expect(proofState({ ...base, expires_at: "2026-12-10T11:59:00Z" }, now)).toBe("expired");
  });

  it("keeps an answer after the link ends, and takes only one", () => {
    const answered = { ...base, decision: "approved", expires_at: "2026-12-09T00:00:00Z" };
    expect(proofState(answered, now)).toBe("approved");
    expect(proofCanAnswer(answered, now)).toBe(false);
    expect(proofCanAnswer({ ...base, decision: "changes" }, now)).toBe(false);
    expect(proofCanAnswer(base, now)).toBe(true);
  });

  it("shows pictures only while the link is live", () => {
    expect(proofCanView(base, now)).toBe(true);
    expect(proofCanView({ ...base, decision: "approved" }, now)).toBe(true);
    expect(proofCanView({ ...base, revoked_at: "2026-12-09T00:00:00Z" }, now)).toBe(false);
    expect(proofCanView({ ...base, decision: "approved", revoked_at: "2026-12-09T00:00:00Z" }, now)).toBe(false);
    expect(proofCanView({ ...base, expires_at: "2026-12-10T12:00:00Z" }, now)).toBe(false);
  });

  it("is quiet only when open, really sent, and past the setting", () => {
    expect(proofIsQuiet(base, 3, now)).toBe(false);
    expect(proofIsQuiet(base, 1, now)).toBe(true);
    expect(proofIsQuiet({ ...base, emailed_test: true }, 1, now)).toBe(false);
    expect(proofIsQuiet({ ...base, decision: "approved" }, 1, now)).toBe(false);
  });
});

describe("what goes in and comes back", () => {
  const team = "11111111-1111-4111-8111-111111111111";
  it("needs an address and at least one team", () => {
    expect(ProofRequest.safeParse({ email: " Coach@Example.com ", name: "", message: "", teams: [team] }).data?.email).toBe("coach@example.com");
    expect(ProofRequest.safeParse({ email: "coach@example.com", name: "", message: "", teams: [] }).success).toBe(false);
    expect(ProofRequest.safeParse({ email: "", name: "", message: "", teams: [team] }).success).toBe(false);
    expect(ProofRequest.safeParse({ email: "coach@example.com", name: "", message: "", teams: ["../x"] }).success).toBe(false);
  });

  it("takes Approve or Request changes and bounded notes, nothing else", () => {
    expect(ProofAnswer.safeParse({ decision: "approved", note: "", notes: {} }).success).toBe(true);
    expect(ProofAnswer.safeParse({ decision: "changes", note: "Two names swapped", notes: { [team]: "Back row" } }).success).toBe(true);
    expect(ProofAnswer.safeParse({ decision: "delete", note: "", notes: {} }).success).toBe(false);
    expect(ProofAnswer.safeParse({ decision: "approved", note: "", notes: { nope: "x" } }).success).toBe(false);
    expect(ProofAnswer.safeParse({ decision: "approved", note: "", notes: { [team]: "x".repeat(2001) } }).success).toBe(false);
  });

  it("reads stored names and settings defensively", () => {
    expect(rosterOf([{ name: "Al Smith", type: "player" }, { name: "Cy Lee", type: "coach" }, { nope: 1 }, "x"])).toEqual([
      { name: "Al Smith", type: "player" },
      { name: "Cy Lee", type: "coach" },
    ]);
    expect(rosterOf(null)).toEqual([]);
    expect(daysSetting(14, 14, 90)).toBe(14);
    expect(daysSetting("7", 14, 90)).toBe(7);
    expect(daysSetting(0, 14, 90)).toBe(14);
    expect(daysSetting(500, 14, 90)).toBe(14);
    expect(teamList(["U10 Blue"])).toBe("U10 Blue");
    expect(teamList(["A", "B"])).toBe("A and B");
    expect(teamList(["A", "B", "C", "D", "A"])).toBe("A, B and 2 more");
  });
});

describe("the proof email", () => {
  const words = { contact: "Pat", league: "River League", teams: "U10 Blue", note: "", proof_link: "https://example.com/proof/abc", link_expires: "Tue, Dec 22, 2026", sender: "Alex", company: "Photo Co" };
  it("carries the link and leaves the note out when there is none", () => {
    const mail = renderMessage("proofs.send", words);
    expect(mail.subject).toBe("River League: team photo proof to check");
    expect(mail.body).toContain("https://example.com/proof/abc");
    expect(mail.body).not.toContain("{");
    expect(mail.body).not.toContain("—");
    expect(renderMessage("proofs.send", { ...words, note: "Check the back row." }).body).toContain("Check the back row.");
  });

  it("cannot be saved without the link", () => {
    const def = messageDef("proofs.send")!;
    expect(templateProblem(def, def.subject, def.body)).toBeNull();
    expect(templateProblem(def, def.subject, "Hi {contact}, please look.")).toMatch(/proof_link/);
  });
});

describe("the proof picture", () => {
  it("is smaller than the board picture and marked across its pixels", async () => {
    const { proofCopy, proofOverlay, PROOF_EDGE } = await import("@/lib/production/proof-image");
    const plain = await sharp({ create: { width: 1600, height: 1067, channels: 3, background: { r: 40, g: 80, b: 140 } } }).jpeg().toBuffer();
    const out = await proofCopy(plain);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([PROOF_EDGE, 934]);
    // A flat picture stays flat when shrunk; the watermark is what makes it uneven.
    const flat = await sharp(await sharp(plain).resize(PROOF_EDGE).toBuffer()).stats();
    const marked = await sharp(out).stats();
    expect(flat.channels[0].stdev).toBeLessThan(1);
    expect(marked.channels[0].stdev).toBeGreaterThan(8);
    // Drawn as lines, never as text: the server has no fonts.
    expect(proofOverlay(1400, 934)).not.toContain("<text");
  });
});

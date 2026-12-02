import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blockableDomain, blockProblem, PUBLIC_MAIL_DOMAINS } from "@/lib/support/blocked";
import { isBlocked, parseThread } from "@/lib/support/parse";

describe("blockableDomain", () => {
  it("offers a company's domain and never a public one", () => {
    expect(blockableDomain("Sales@Promo.Example")).toBe("promo.example");
    expect(blockableDomain("parent@gmail.com")).toBeNull();
    expect(blockableDomain("not an address")).toBeNull();
    expect(blockableDomain(null)).toBeNull();
  });
  it("lists the same public domains as the database", () => {
    const sql = readFileSync("supabase/migrations/20261203010000_support_blocked_senders.sql", "utf8");
    const listed = sql.slice(sql.indexOf("function private.public_mail_domains"), sql.indexOf("revoke all on function private.public_mail_domains"));
    const inSql = [...listed.matchAll(/'([a-z0-9.-]+\.[a-z]+)'/g)].map((m) => m[1]).sort();
    expect(inSql).toEqual([...PUBLIC_MAIL_DOMAINS].sort());
  });
});

describe("blockProblem", () => {
  it("puts the database's refusal in plain words", () => {
    expect(blockProblem("a league contact uses that domain; it cannot be blocked")).toContain("league contact");
    expect(blockProblem("something else")).toContain("could not be blocked");
  });
});

describe("isBlocked", () => {
  const blocked = [{ kind: "address" as const, value: "one@shop.test" }, { kind: "domain" as const, value: "promo.test" }];
  it("matches an address or anyone at a domain", () => {
    expect(isBlocked("One@Shop.test", blocked)).toBe(true);
    expect(isBlocked("two@shop.test", blocked)).toBe(false);
    expect(isBlocked("anyone@promo.test", blocked)).toBe(true);
    expect(isBlocked("anyone@sub.promo.test", blocked)).toBe(false);
    expect(isBlocked(null, blocked)).toBe(false);
  });
});

describe("parseThread with blocked senders", () => {
  const message = (id: string, from: string, replyTo?: string) => ({
    id,
    threadId: "t1",
    internalDate: "1796000000000",
    labelIds: ["INBOX"],
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: from },
        { name: "To", value: "help@snap.test" },
        { name: "Subject", value: "Hello" },
        ...(replyTo ? [{ name: "Reply-To", value: replyTo }] : []),
      ],
      body: { data: Buffer.from("Hi").toString("base64url"), size: 2 },
    },
  });
  it("leaves out mail from a blocked sender, direct or through a website form", () => {
    const thread = parseThread(
      { id: "t1", messages: [message("m1", "Rep <rep@promo.test>"), message("m2", "Site <forms@snap.test>", "x@promo.test"), message("m3", "Pat <pat@family.test>")] },
      ["help@snap.test", "forms@snap.test"],
      [],
      ["help@snap.test"],
      [{ kind: "domain", value: "promo.test" }],
    );
    expect(thread.messages.map((m) => m.id)).toEqual(["m3"]);
  });
});

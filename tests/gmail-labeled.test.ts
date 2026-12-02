import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { cleanLabel, labeledMailboxes, openLabeledMailbox, pickUserLabel, threadCarries } = await import("@/lib/gmail/labeled");

const rows = (value: unknown) => [{ key: "mail.label_mailboxes", value }];

describe("labeled mailboxes", () => {
  it("reads the setting and drops what is not usable", () => {
    expect(
      labeledMailboxes(
        rows([
          { mailbox: " Planner@Snap.example ", label: "  Platform " },
          { mailbox: "planner@snap.example", label: "Twice" },
          { mailbox: "not an address", label: "Platform" },
          { mailbox: "other@snap.example", label: "" },
          { mailbox: "box@snap.example", label: "Platform" },
          "text",
        ]),
        ["Box@snap.example"],
      ),
    ).toEqual([{ mailbox: "planner@snap.example", label: "Platform" }]);
    expect(labeledMailboxes(rows("x"))).toEqual([]);
    expect(labeledMailboxes([])).toEqual([]);
  });

  it("accepts a short label name only", () => {
    expect(cleanLabel(" My   label ")).toBe("My label");
    expect(cleanLabel("")).toBeNull();
    expect(cleanLabel("x".repeat(61))).toBeNull();
    expect(cleanLabel(4)).toBeNull();
  });

  it("matches only a label the person made, never one Gmail keeps", () => {
    const labels = [
      { id: "INBOX", name: "INBOX", type: "system" },
      { id: "Label_7", name: "Platform", type: "user" },
    ];
    expect(pickUserLabel(labels, "platform")).toBe("Label_7");
    expect(pickUserLabel(labels, "inbox")).toBeNull();
    expect(pickUserLabel(labels, "Other")).toBeNull();
  });

  it("knows when a thread carries the label", () => {
    expect(threadCarries({ id: "t", messages: [{ id: "a", threadId: "t", labelIds: ["INBOX"] }, { id: "b", threadId: "t", labelIds: ["Label_7"] }] }, "Label_7")).toBe(true);
    expect(threadCarries({ id: "t", messages: [{ id: "a", threadId: "t", labelIds: ["INBOX"] }] }, "Label_7")).toBe(false);
    expect(threadCarries({ id: "t" }, "Label_7")).toBe(false);
  });
});

// A stand-in mailbox: one labeled thread, one unlabeled.
function mailbox() {
  const calls: string[] = [];
  const threads: Record<string, unknown> = {
    yes: { id: "yes", messages: [{ id: "m1", threadId: "yes", labelIds: ["Label_7"] }, { id: "m2", threadId: "yes", labelIds: ["INBOX"] }] },
    no: { id: "no", messages: [{ id: "m3", threadId: "no", labelIds: ["INBOX"] }] },
  };
  const messages: Record<string, unknown> = {
    m1: { id: "m1", threadId: "yes", labelIds: ["Label_7"] },
    m2: { id: "m2", threadId: "yes", labelIds: ["INBOX"] },
    m3: { id: "m3", threadId: "no", labelIds: ["INBOX"] },
  };
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("token")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    calls.push(`${init?.method ?? "GET"} ${u.split("/users/")[1]}`);
    const path = u.split("/users/")[1].split("/").slice(1).join("/");
    if (path === "labels") return new Response(JSON.stringify({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }, { id: "Label_7", name: "Platform", type: "user" }] }));
    if (path.startsWith("threads?")) return new Response(JSON.stringify({ threads: [{ id: "yes" }] }));
    const t = path.match(/^threads\/([^?]+)/);
    if (t) return new Response(JSON.stringify(threads[t[1]]));
    const a = path.match(/^messages\/([^/?]+)\/attachments\//);
    if (a) return new Response(JSON.stringify({ data: Buffer.from("file").toString("base64url") }));
    const m = path.match(/^messages\/([^/?]+)/);
    if (m) return new Response(JSON.stringify(messages[m[1]]));
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const { generateKeyPairSync } = await import("node:crypto");
const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const sa = { client_email: "svc@example.com", private_key: key, token_uri: "https://example.com/token" };

describe("the labeled mailbox reader", () => {
  it("lists by the label's id and reads only threads that carry it", async () => {
    const box = mailbox();
    const r = await openLabeledMailbox(sa, { mailbox: "planner@snap.example", label: "Platform" }, box.fetchImpl);
    expect(await r.threadIds()).toEqual(["yes"]);
    expect(box.calls.some((c) => c.includes("labelIds=Label_7"))).toBe(true);
    expect((await r.thread("yes"))?.id).toBe("yes");
    expect(await r.thread("no")).toBeNull();
  });

  it("reads a message or a file only when its thread carries the label", async () => {
    const box = mailbox();
    const r = await openLabeledMailbox(sa, { mailbox: "planner@snap.example", label: "Platform" }, box.fetchImpl);
    expect((await r.message("m2"))?.id).toBe("m2");
    expect(await r.message("m3")).toBeNull();
    expect(await r.attachment("m3", "att")).toBeNull();
    expect(Buffer.from((await r.attachment("m1", "att"))!).toString()).toBe("file");
    expect(box.calls.every((c) => c.startsWith("GET "))).toBe(true);
  });

  it("refuses a label Gmail keeps itself", async () => {
    const box = mailbox();
    await expect(openLabeledMailbox(sa, { mailbox: "planner@snap.example", label: "INBOX" }, box.fetchImpl)).rejects.toThrow(/was not found/);
  });
});

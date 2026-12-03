import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = { key: string; value: unknown };
const JOB = "40000000-0000-4000-8000-0000000000a1";
const ORG = "50000000-0000-4000-8000-0000000000a1";
const PERSON = "10000000-0000-4000-8000-0000000000a1";
const state: { settings: Row[]; raw: string[]; inserts: { table: string; row: Record<string, unknown> }[]; job: unknown } = {
  settings: [],
  raw: [],
  inserts: [],
  job: null,
};

function table(name: string) {
  const many = name === "settings" ? state.settings : name === "job_contacts" ? [{ contacts: { full_name: "Coach Lee", email: "Coach@League.example" } }] : [];
  const one = name === "jobs" ? state.job : name === "profiles" ? { full_name: "Alex Rivera" } : name === "companies" ? { name: "Snap Example" } : null;
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: one });
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: many });
  chain.insert = (row: Record<string, unknown>) => {
    state.inserts.push({ table: name, row });
    const done = { data: { id: "conv-1" }, error: null };
    return { select: () => ({ single: async () => done }), then: (resolve: (v: unknown) => unknown) => resolve({ error: null }) };
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: table }) }));
vi.mock("@/lib/gmail/labeled", () => ({ labeledMailboxes: () => [], openLabeledMailbox: async () => null }));
vi.mock("@/lib/gmail/client", () => ({
  loadServiceAccount: async () => ({ client_email: "svc@example.com", private_key: "k", token_uri: "https://example.com" }),
  allowedMailboxes: (rows: Row[]) => (rows.find((r) => r.key === "mail.mailboxes")?.value as string[]) ?? [],
  createGmailClient: () => ({
    sendRaw: async (raw: string) => {
      state.raw.push(Buffer.from(raw, "base64url").toString());
      return { id: "m1", threadId: "t1" };
    },
  }),
}));

const { sendPlanningEmail } = await import("@/lib/mail/compose");

const input = { companyId: "co", authorId: PERSON, jobId: JOB, to: ["Coach@League.example"], subject: "Field map", body: "Here is the map." };
const live = [
  { key: "mail.test_mode", value: false },
  { key: "mail.mailboxes", value: ["box@snap.example"] },
  { key: "mail.from_planning", value: "planning@snap.example" },
];

beforeEach(() => {
  state.settings = live;
  state.raw = [];
  state.inserts = [];
  state.job = { id: JOB, org_id: ORG };
});

describe("a new planning email", () => {
  it("leaves from the planning address in the writer's name and starts a planning conversation on the job", async () => {
    const r = await sendPlanningEmail(input);
    expect(r).toEqual({ ok: true, testMode: false, sentTo: ["coach@league.example"], conversationId: "conv-1" });
    const headers = state.raw[0].split("\r\n\r\n")[0];
    expect(headers).toContain('From: "Alex at Snap Example" <planning@snap.example>\r\n');
    expect(headers).toContain("To: coach@league.example\r\n");
    const conv = state.inserts.find((i) => i.table === "support_conversations")!.row;
    expect(conv).toMatchObject({
      mailbox: "box@snap.example", gmail_thread_id: "t1", kind: "planning", job_id: JOB, organization_id: ORG,
      customer_email: "coach@league.example", customer_name: "Coach Lee", status: "waiting_customer", assignee_id: PERSON,
    });
    const msg = state.inserts.find((i) => i.table === "support_messages")!.row;
    expect(msg).toMatchObject({ direction: "out", gmail_message_id: "m1", from_address: "planning@snap.example", author_id: PERSON });
  });

  it("goes only to the test address in test mode and is kept as a note, with its thread so an answer can come back", async () => {
    state.settings = [...live.slice(1), { key: "mail.test_recipient", value: "owner@snap.example" }];
    const r = await sendPlanningEmail(input);
    expect(r).toMatchObject({ ok: true, testMode: true, sentTo: ["owner@snap.example"] });
    expect(state.raw[0].split("\r\n\r\n")[0]).toContain("To: owner@snap.example\r\n");
    expect(state.raw[0]).not.toMatch(/^To:.*league\.example/m);
    expect(state.inserts.find((i) => i.table === "support_conversations")!.row).toMatchObject({ gmail_thread_id: "t1" });
    const msg = state.inserts.find((i) => i.table === "support_messages")!.row;
    expect(msg.direction).toBe("note");
    expect(String(msg.body_text)).toContain("coach@league.example did not get it");
  });

  it("sends nothing without a job, a recipient, or a plain address", async () => {
    state.job = null;
    expect((await sendPlanningEmail(input)).ok).toBe(false);
    state.job = { id: JOB, org_id: ORG };
    expect((await sendPlanningEmail({ ...input, to: [] })).ok).toBe(false);
    expect((await sendPlanningEmail({ ...input, to: ["Coach <coach@league.example>"] })).ok).toBe(false);
    expect((await sendPlanningEmail({ ...input, to: Array.from({ length: 6 }, (_, i) => `p${i}@league.example`) })).ok).toBe(false);
    expect(state.raw).toHaveLength(0);
    expect(state.inserts).toHaveLength(0);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { GROUP_MAX, planGroup, smsSettingsFrom, testGroupFrom } from "@/lib/sms/guard";
import { crewChanged, freeNumber, groupMovedText, groupStartText, officeLine, phonesKey, replyBody } from "@/lib/sms/group-text";
import { MESSAGES } from "@/lib/messages/catalog";
import { textSends } from "@/lib/messages/texts";

vi.mock("server-only", () => ({}));

const A = { name: "Ann Example", phone: "+12155550101" };
const B = { name: "Bo Example", phone: "+12155550102" };
const live = { enabled: true, testMode: false, testRecipient: null, testGroup: [] as string[] };
const test = { ...live, testMode: true, testGroup: ["+12155550188", "+12155550199"] };

describe("the group text guard", () => {
  it("opens nothing while texts are off or the keys are missing", () => {
    expect(planGroup([A, B], "Hi", { ...live, enabled: false }, true)).toEqual({ send: false, reason: "texts are off" });
    expect(planGroup([A, B], "Hi", live, false).send).toBe(false);
  });

  it("in test mode goes to the test group and never to a crew phone", () => {
    const plan = planGroup([A, B], "Hi", test, true);
    expect(plan).toEqual({ send: true, test: true, phones: ["+12155550188", "+12155550199"], firstBody: "TEST for Ann, Bo: Hi" });
    if (plan.send) for (const m of [A, B]) expect(plan.phones).not.toContain(m.phone);
  });

  it("in test mode holds the group when no test numbers are set, and works with no crew opted in", () => {
    expect(planGroup([A, B], "Hi", { ...test, testGroup: [] }, true).send).toBe(false);
    expect(planGroup([], "Hi", test, true)).toMatchObject({ send: true, firstBody: "TEST for nobody yet: Hi" });
  });

  it("live, goes to the crew, and needs two to nine of them", () => {
    expect(planGroup([A, B], "Hi", live, true)).toEqual({ send: true, test: false, phones: [A.phone, B.phone], firstBody: "Hi" });
    expect(planGroup([A], "Hi", live, true).send).toBe(false);
    const ten = Array.from({ length: GROUP_MAX + 1 }, (_, i) => ({ name: `P${i}`, phone: `+1215555${String(1000 + i)}` }));
    expect(planGroup(ten, "Hi", live, true).send).toBe(false);
  });

  it("reads the test group from settings, dropping what is not a US number", () => {
    expect(testGroupFrom(["(215) 555-0188", "nope", "+12155550188", 5, "215-555-0199"])).toEqual(["+12155550188", "+12155550199"]);
    expect(testGroupFrom("x")).toEqual([]);
    expect(smsSettingsFrom([{ key: "sms.test_group", value: ["2155550188"] }]).testGroup).toEqual(["+12155550188"]);
    expect(smsSettingsFrom([]).testGroup).toEqual([]);
  });
});

describe("group text wording and rules", () => {
  const day = { company: "Photo Co", jobName: "River League", date: "2027-04-17", startTime: "09:00", endTime: "13:00", place: "Main Park, Springfield", link: "https://example.com/field/day" };

  it("writes the first message with the day and its link", () => {
    const text = groupStartText(day);
    expect(text.startsWith("Photo Co: Crew group for River League, Sat, Apr 17, 2027, 9:00 AM to 1:00 PM, Main Park, Springfield.")).toBe(true);
    expect(text).toContain("https://example.com/field/day");
    expect(text.endsWith("Reply STOP to opt out.")).toBe(true);
  });

  it("closes the gaps when times and place are not set", () => {
    expect(groupStartText({ ...day, startTime: null, endTime: null, place: null })).toContain("Crew group for River League, Sat, Apr 17, 2027. Day details:");
  });

  it("uses the company's own wording when it saved one", () => {
    const saved = { "message.text.crew.group_start": { body: "Your crew for {job} is here. {link}" } };
    expect(groupStartText(day, saved)).toBe("Photo Co: Your crew for River League is here. https://example.com/field/day Reply STOP to opt out.");
  });

  it("writes the last line of a replaced group", () => {
    expect(groupMovedText(day)).toContain("The crew for River League on Sat, Apr 17, 2027 has changed");
  });

  it("lists both group texts in the catalog as group texts", () => {
    const defs = MESSAGES.filter((m) => m.key.startsWith("text.crew.group_"));
    expect(defs.map((d) => d.key)).toEqual(["text.crew.group_start", "text.crew.group_moved"]);
    for (const d of defs) expect(textSends(d).pill).toBe("Group text");
  });

  it("puts the writer's first name in front of what the office says", () => {
    expect(officeLine("Alex Example", "Gate 2 today")).toBe("Alex: Gate 2 today");
    expect(officeLine(null, "Gate 2 today")).toBe("Gate 2 today");
  });

  it("knows when the crew is no longer the people in the group", () => {
    expect(crewChanged(["a", "b"], ["b", "a"])).toBe(false);
    expect(crewChanged(["a", "b", "c"], ["a", "b"])).toBe(true);
    expect(crewChanged(["a"], ["a", "b"])).toBe(true);
    expect(crewChanged(["a", "c"], ["a", "b", null])).toBe(true);
  });

  it("gives the same crew on a second day another company number, or none", () => {
    const pool = ["+16105550001", "+16105550002"];
    const phones = [B.phone, A.phone];
    expect(phonesKey(phones)).toBe(phonesKey([A.phone, B.phone]));
    expect(freeNumber(pool, phones, [])).toBe(pool[0]);
    expect(freeNumber(pool, phones, [{ sender_phone: pool[0], sent_to: [A.phone, B.phone] }])).toBe(pool[1]);
    expect(freeNumber(pool, phones, [{ sender_phone: pool[0], sent_to: [A.phone] }])).toBe(pool[0]);
    expect(freeNumber([pool[0]], phones, [{ sender_phone: pool[0], sent_to: [A.phone, B.phone] }])).toBeNull();
  });

  it("keeps a reply's words, or says it was a picture", () => {
    expect(replyBody("  Here  ", false)).toBe("Here");
    expect(replyBody("", true)).toBe("(sent a picture)");
    expect(replyBody(null, false)).toBe("(empty message)");
  });
});

describe("the carrier calls for a group", () => {
  afterEach(() => vi.unstubAllGlobals());
  const keys = { accountSid: `AC${"a".repeat(32)}`, authToken: "t".repeat(32), serviceSid: `MG${"b".repeat(32)}` };

  function capture(reply: unknown, status = 200) {
    const calls: { url: string; method: string; body: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: String(init.body ?? "") });
      return new Response(status === 204 ? null : JSON.stringify(reply), { status });
    });
    return calls;
  }

  it("joins the company's number as the platform and each phone by its number", async () => {
    const t = await import("@/lib/sms/twilio");
    const calls = capture({ sid: "MB1" });
    expect(await t.joinAsCompany(keys, "CH1", "+16105550001")).toEqual({ ok: true, sid: "MB1" });
    expect(await t.addPhone(keys, "CH1", A.phone)).toEqual({ ok: true, sid: "MB1" });
    expect(calls[0].url).toBe("https://conversations.twilio.com/v1/Conversations/CH1/Participants");
    expect(new URLSearchParams(calls[0].body).get("MessagingBinding.ProjectedAddress")).toBe("+16105550001");
    expect(new URLSearchParams(calls[0].body).get("Identity")).toBe(t.GROUP_IDENTITY);
    expect([...new URLSearchParams(calls[1].body).entries()]).toEqual([["MessagingBinding.Address", A.phone]]);
  });

  it("speaks as the platform, asks for replies, and closes", async () => {
    const t = await import("@/lib/sms/twilio");
    const calls = capture({ sid: "X1" });
    await t.sayInConversation(keys, "CH1", "Hello");
    await t.watchConversation(keys, "CH1", "https://example.com/api/sms/group");
    await t.closeConversation(keys, "CH1");
    expect(Object.fromEntries(new URLSearchParams(calls[0].body))).toEqual({ Author: t.GROUP_IDENTITY, Body: "Hello" });
    expect(calls[1].url.endsWith("/Conversations/CH1/Webhooks")).toBe(true);
    expect(new URLSearchParams(calls[1].body).get("Configuration.Url")).toBe("https://example.com/api/sms/group");
    expect(new URLSearchParams(calls[1].body).get("Configuration.Filters")).toBe("onMessageAdded");
    expect(Object.fromEntries(new URLSearchParams(calls[2].body))).toEqual({ State: "closed" });
  });

  it("reads the company's numbers from the text service and passes on a refusal", async () => {
    const t = await import("@/lib/sms/twilio");
    capture({ phone_numbers: [{ phone_number: "+16105550002" }, { phone_number: "+16105550001" }, { phone_number: "12345" }] });
    expect(await t.serviceNumbers(keys)).toEqual({ ok: true, numbers: ["+16105550001", "+16105550002"] });
    capture({ message: "Group MMS already exists" }, 409);
    expect(await t.addPhone(keys, "CH1", A.phone)).toEqual({ ok: false, error: "carrier refused: Group MMS already exists" });
  });
});

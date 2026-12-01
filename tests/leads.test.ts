import { describe, expect, it } from "vitest";
import { CallInput, callSummary, isOpenLead, leadGaps, parseLead } from "@/lib/leads/shape";

const form = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe("new-league leads", () => {
  it("reads a full lead form", () => {
    const r = parseLead(form({ org_name: " River League ", contact_email: "pat@example.com", teams: "12", participants: "140", sports: "Soccer, soccer , Flag football", source: "phone" }));
    expect(r).toMatchObject({ ok: true, lead: { org_name: "River League", teams: 12, participants: 140, sports: ["Soccer", "soccer", "Flag football"], source: "phone", contact_name: null, notes: null } });
  });

  it("takes just a name and leaves the rest empty", () => {
    const r = parseLead(form({ org_name: "Hill Club" }));
    expect(r).toMatchObject({ ok: true, lead: { teams: null, participants: null, sports: [], source: "other" } });
  });

  it("says what is wrong in plain words", () => {
    expect(parseLead(form({ org_name: "" }))).toEqual({ ok: false, message: "Give the league or organization a name." });
    expect(parseLead(form({ org_name: "Hill Club", contact_email: "nope" }))).toEqual({ ok: false, message: "That email address does not look right." });
    expect(parseLead(form({ org_name: "Hill Club", teams: "a few" }))).toEqual({ ok: false, message: "Teams and players are whole numbers." });
    expect(parseLead(form({ org_name: "Hill Club", participants: "-3" }))).toMatchObject({ ok: false });
  });

  it("lists the qualifying questions still unanswered", () => {
    expect(leadGaps({ teams: null, participants: 90, sports: [], preferred_dates: null, heard_from: "A coach" })).toEqual(["teams", "sport", "preferred dates"]);
    expect(leadGaps({ teams: 0, participants: 90, sports: ["Swim"], preferred_dates: "May", heard_from: "Web" })).toEqual([]);
  });

  it("keeps won and lost leads off the board", () => {
    expect(["new", "qualified", "offered", "won", "lost"].filter(isOpenLead)).toEqual(["new", "qualified", "offered"]);
  });
});

describe("logged calls", () => {
  it("writes one line for the timeline", () => {
    expect(callSummary({ direction: "in", who: "Pat Coach", about: "Asked about spring dates" })).toBe("Call from Pat Coach: Asked about spring dates");
    expect(callSummary({ direction: "out", who: null, about: "Left a voicemail" })).toBe("Called the league: Left a voicemail");
  });

  it("needs what the call was about", () => {
    expect(CallInput.safeParse({ direction: "in", who: "", about: "", outcome: "" }).success).toBe(false);
    expect(CallInput.parse({ direction: "out", who: " ", about: "Rosters", outcome: "" })).toEqual({ direction: "out", who: null, about: "Rosters", outcome: null });
  });
});

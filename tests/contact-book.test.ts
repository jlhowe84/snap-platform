import { describe, expect, it } from "vitest";
import { findTwins, parseContact, parseContactBasics, parseJobContact, roleLabel } from "@/lib/contacts/edit";

describe("contact book forms", () => {
  it("reads a person, turning blanks into nothing", () => {
    const r = parseContact({ full_name: " Pat Lee ", email: "", phone: " ", role_title: "", preferred_channel: "", notes: "" });
    expect(r.ok && r.values).toEqual({ full_name: "Pat Lee", email: null, phone: null, role_title: null, preferred_channel: null, notes: null });
  });
  it("keeps several addresses, tidied and separated by commas", () => {
    const r = parseContactBasics({ full_name: "Pat Lee", email: "Pat@League.org; pat.lee@home.net  pat@league.org", phone: "" });
    expect(r.ok && r.values.email).toBe("pat@league.org, pat.lee@home.net");
  });
  it("refuses an address that is not one, and a missing name", () => {
    const bad = parseContactBasics({ full_name: "Pat Lee", email: "pat at league", phone: "" });
    expect(!bad.ok && bad.message).toMatch(/email/);
    const none = parseContactBasics({ full_name: " ", email: "", phone: "" });
    expect(!none.ok && none.message).toMatch(/name/);
  });
});

describe("a person's place on a job", () => {
  it("reads the role and the two ticks", () => {
    const r = parseJobContact({ role: "President", is_primary: "on", gets_email: "on" });
    expect(r.ok && r.values).toEqual({ role: "president", is_primary: true, gets_email: true });
  });
  it("an unticked box is off, so a person can be listed without getting the job's emails", () => {
    const r = parseJobContact({ role: "day-of contact" });
    expect(r.ok && r.values).toEqual({ role: "day-of contact", is_primary: false, gets_email: false });
  });
  it("refuses a role that is not on the list", () => {
    expect(parseJobContact({ role: "mascot" }).ok).toBe(false);
  });
  it("shows a role with a capital", () => {
    expect(roleLabel("day-of contact")).toBe("Day-of contact");
    expect(roleLabel(null)).toBe("");
  });
});

describe("possible duplicates", () => {
  const people = [
    { id: "a", full_name: "Pat Lee", email: "pat@league.org" },
    { id: "b", full_name: "Patricia Lee", email: "other@x.org; PAT@league.org" },
    { id: "c", full_name: "pat  lee.", email: null },
    { id: "d", full_name: "Sam Roe", email: "sam@league.org" },
  ];
  it("pairs records that share an address or a name, and says which", () => {
    const twins = findTwins(people);
    expect(twins.get("a")).toEqual([{ id: "b", why: "email" }, { id: "c", why: "name" }]);
    expect(twins.get("b")).toEqual([{ id: "a", why: "email" }]);
    expect(twins.get("c")).toEqual([{ id: "a", why: "name" }]);
  });
  it("leaves a person with no match out", () => {
    expect(findTwins(people).has("d")).toBe(false);
  });
});

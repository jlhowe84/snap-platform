import { describe, expect, it } from "vitest";
import { parseLeagueEdit, parsePersonEdit } from "@/lib/leagues/edit";

const league = {
  name: " Harleysville Baseball ", short_name: "", org_type: "league", relationship: "Customer", active: "yes",
  sports: "Baseball, Softball,, Baseball", seasons: "Spring, Fall", size_note: "", website: "hbaseball.org",
  email: "", phone: "", address: "", history: "",
};

describe("league details form", () => {
  it("reads the form, turning blanks into nothing and tidying lists", () => {
    const r = parseLeagueEdit(league);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.values).toMatchObject({
      name: "Harleysville Baseball", short_name: null, org_type: "league", relationship: "Customer", active: true,
      sports: ["Baseball", "Softball"], seasons: ["Spring", "Fall"], size_note: null, email: null, history: null,
    });
  });
  it("adds https:// to a website typed without it and keeps one typed with it", () => {
    const bare = parseLeagueEdit(league);
    const full = parseLeagueEdit({ ...league, website: "http://hbaseball.org/photos" });
    const none = parseLeagueEdit({ ...league, website: " " });
    expect(bare.ok && bare.values.website).toBe("https://hbaseball.org");
    expect(full.ok && full.values.website).toBe("http://hbaseball.org/photos");
    expect(none.ok && none.values.website).toBeNull();
  });
  it("turns a league inactive", () => {
    const r = parseLeagueEdit({ ...league, active: "no" });
    expect(r.ok && r.values.active).toBe(false);
  });
  it("says what is wrong in plain words", () => {
    expect(parseLeagueEdit({ ...league, name: " " })).toEqual({ ok: false, message: "The league needs a name, 2 to 160 characters." });
    expect(parseLeagueEdit({ ...league, email: "not an email" })).toMatchObject({ ok: false, message: "Check the league's email address." });
    expect(parseLeagueEdit({ ...league, website: "not a site" })).toMatchObject({ ok: false });
    expect(parseLeagueEdit({ ...league, org_type: "franchise" })).toMatchObject({ ok: false });
  });
});

describe("league person form", () => {
  const person = { full_name: " Dana Smith ", role: "", email: "", phone: "215-555-0100", preferred_channel: "", is_primary: "on" };
  it("reads the person and their role", () => {
    const r = parsePersonEdit(person);
    expect(r.ok && r.values).toEqual({ full_name: "Dana Smith", role: null, email: null, phone: "215-555-0100", preferred_channel: null, is_primary: true });
  });
  it("leaves the main contact box unticked when it is not sent", () => {
    const { is_primary: _unused, ...rest } = person;
    void _unused;
    const r = parsePersonEdit(rest);
    expect(r.ok && r.values.is_primary).toBe(false);
  });
  it("needs a name and a readable email", () => {
    expect(parsePersonEdit({ ...person, full_name: "" })).toEqual({ ok: false, message: "The person needs a name." });
    expect(parsePersonEdit({ ...person, email: "dana@" })).toEqual({ ok: false, message: "Check the email address." });
    expect(parsePersonEdit({ ...person, preferred_channel: "fax" })).toMatchObject({ ok: false });
  });
});

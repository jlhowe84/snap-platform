import { describe, expect, it } from "vitest";
import { fillInvite, inviteKind, inviteProblem, inviteStatus, quietInvites, withoutInviteBlanks, type InviteLink } from "@/lib/portal/invite";
import { MESSAGES, messageDef, renderMessage, templateProblem } from "@/lib/messages/catalog";
import { nextStep } from "@/lib/jobs/next-step";
import { unfilledNotes } from "@/lib/support/saved";

const now = new Date("2026-12-20T12:00:00Z");
const link = (over: Partial<InviteLink> = {}): InviteLink => ({
  contact_id: "c1",
  created_at: "2026-12-03T15:00:00Z",
  expires_at: "2027-02-10T00:00:00Z",
  last_used_at: null,
  revoked_at: null,
  emailed_at: "2026-12-03T15:00:00Z",
  emailed_test: false,
  ...over,
});

describe("portal invite wording", () => {
  it("is in the catalog, keeps the link, and has no long dashes", () => {
    for (const key of ["portal.invite", "portal.invite_reminder"]) {
      const def = messageDef(key)!;
      expect(def.sends).toBe("compose");
      expect(templateProblem(def, def.subject, def.body)).toBeNull();
      expect(def.subject + def.body).not.toMatch(/[–—]/);
    }
    expect(MESSAGES.filter((m) => m.key.startsWith("portal.")).length).toBe(2);
  });

  it("leaves the two per-person blanks for the sender to fill", () => {
    const draft = renderMessage("portal.invite", {
      contact: "{contact}",
      portal_link: "{portal_link}",
      league: "River League",
      photo_day: "Sat, Apr 17, 2027",
      link_expires: "Wed, Jun 16, 2027",
      guides: "a short portal guide and a planning guide",
      company: "Photo Co",
    });
    expect(draft.body).toContain("we have attached a short portal guide and a planning guide.");
    expect(inviteProblem(draft.body)).toBeNull();
    expect(unfilledNotes(withoutInviteBlanks(draft.body))).toEqual([]);
    const a = fillInvite(draft.body, { firstName: "Pat", url: "https://x.test/p/aaa" });
    const b = fillInvite(draft.body, { firstName: null, url: "https://x.test/p/bbb" });
    expect(a).toContain("Hi Pat,");
    expect(a).toContain("https://x.test/p/aaa");
    expect(b).toContain("Hi there,");
    expect(b).not.toContain("aaa");
    expect(a + b).not.toMatch(/\{[a-z_]+\}/);
  });

  it("says nothing about guides when none is on file", () => {
    for (const key of ["portal.invite", "portal.invite_reminder"]) {
      const draft = renderMessage(key, { contact: "{contact}", portal_link: "{portal_link}", league: "River League", photo_day: "Sat, Apr 17, 2027", link_expires: "Wed, Jun 16, 2027", guides: "", company: "Photo Co" });
      expect(draft.body).not.toMatch(/attached|guide/);
      expect(unfilledNotes(withoutInviteBlanks(draft.body))).toEqual([]);
    }
  });

  it("refuses a message with the link blank removed", () => {
    expect(inviteProblem("Hi {contact}, see you soon.")).toMatch(/portal_link/);
  });

  it("reads the page's invite switch", () => {
    expect(inviteKind("1")).toBe("invite");
    expect(inviteKind("reminder")).toBe("reminder");
    expect(inviteKind(undefined)).toBeNull();
  });
});

describe("inviteStatus", () => {
  it("is quiet once a real invite has sat unopened for the set days", () => {
    expect(inviteStatus([link()], now)).toMatchObject({ opened: false, quiet: true, daysSince: 16, test: false });
    expect(inviteStatus([link({ emailed_at: "2026-12-15T15:00:00Z" })], now).quiet).toBe(false);
  });

  it("counts any used link as opened, even an older one", () => {
    const s = inviteStatus([link(), link({ emailed_at: null, last_used_at: "2026-11-30T10:00:00Z" })], now);
    expect(s.opened).toBe(true);
    expect(s.quiet).toBe(false);
  });

  it("never nags about a test invite, a revoked link or a copied link", () => {
    expect(inviteStatus([link({ emailed_test: true })], now)).toMatchObject({ quiet: false, test: true });
    expect(inviteStatus([link({ revoked_at: "2026-12-04T00:00:00Z" })], now).quiet).toBe(false);
    expect(inviteStatus([link({ emailed_at: null })], now)).toMatchObject({ emailedAt: null, quiet: false });
  });

  it("lists quiet invites per job and contact, longest wait first", () => {
    const rows = quietInvites(
      [
        { ...link(), job_id: "j1" },
        { ...link({ contact_id: "c2", emailed_at: "2026-12-10T00:00:00Z" }), job_id: "j1" },
        { ...link({ contact_id: "c3" }), job_id: "j2" },
        { ...link({ contact_id: "c3", emailed_at: null, last_used_at: "2026-12-05T00:00:00Z" }), job_id: "j2" },
      ],
      now,
    );
    expect(rows.map((r) => `${r.jobId}:${r.contactId}`)).toEqual(["j1:c1", "j1:c2"]);
  });
});

describe("nextStep with an invite", () => {
  const base = {
    status: "planning",
    day: { id: "d1", date: "2027-04-18", agreement_signed: false, planning_form: null, roster: null, schedule: null },
    hasFinishedRoster: false,
    shifts: [],
    setup: { done: 0, total: 4 },
    plannedElsewhere: false,
  };
  it("moves from send, to waiting, to remind, to opened", () => {
    expect(nextStep({ ...base, invite: { emailedOn: null, opened: false, quiet: false } })).toMatchObject({ waitsOn: "office", text: expect.stringMatching(/Email the coordinator/) });
    expect(nextStep({ ...base, invite: { emailedOn: "Dec 3, 2026", opened: false, quiet: false } })).toMatchObject({ waitsOn: "league" });
    expect(nextStep({ ...base, invite: { emailedOn: "Dec 3, 2026", opened: false, quiet: true } })).toMatchObject({ waitsOn: "office", text: expect.stringMatching(/reminder/) });
    expect(nextStep({ ...base, invite: { emailedOn: "Dec 3, 2026", opened: true, quiet: false } })?.text).toMatch(/opened the portal/);
  });
});

describe("answering inside a test thread", () => {
  it("keeps the test email's subject after Re:, so mail apps keep one thread", async () => {
    const { guardMail, testThreadSubject } = await import("@/lib/mail/guard");
    const settings = { testMode: true, testRecipient: "owner@snap.example" };
    const first = guardMail({ to: ["pat@example.org"], subject: "River League: your photo day portal" }, settings).subject;
    expect(testThreadSubject("River League: your photo day portal", ["pat@example.org"], settings)).toBe(`Re: ${first}`);
    expect(testThreadSubject("Re: RE: River League: your photo day portal", ["pat@example.org"], settings)).toBe(`Re: ${first}`);
  });
});

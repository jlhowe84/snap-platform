import { describe, expect, it } from "vitest";
import {
  canInvite,
  cleanCode,
  cleanEmail,
  linkExpiry,
  mayAskForSigninMail,
  maySend,
  passwordProblem,
  signinStatus,
} from "@/lib/crew-signin/rules";
import { renderMessage } from "@/lib/messages/catalog";
import { safeNext } from "@/lib/safe-next";
import { signinSiteUrl } from "@/lib/site-url";

const crew = (over: Partial<Parameters<typeof signinStatus>[0]> = {}) => ({
  active: true,
  email: "ann@example.com",
  profile_id: null,
  login_invited_at: null,
  login_invite_test: false,
  ...over,
});

describe("crew sign-in: who gets what", () => {
  it("says where a crew member stands", () => {
    expect(signinStatus(crew())).toBe("not_invited");
    expect(signinStatus(crew({ login_invited_at: "2026-12-04T00:00:00Z" }))).toBe("invited");
    expect(signinStatus(crew({ login_invited_at: "2026-12-04T00:00:00Z", login_invite_test: true }))).toBe("invited_test");
    expect(signinStatus(crew({ profile_id: "p1" }))).toBe("signed_in");
    expect(signinStatus(crew({ email: null }))).toBe("no_email");
    expect(signinStatus(crew({ email: "not an address" }))).toBe("no_email");
    expect(signinStatus(crew({ active: false }))).toBe("inactive");
  });

  it("lets the office invite only active crew with an email who have not signed in", () => {
    expect(canInvite(crew())).toBe(true);
    expect(canInvite(crew({ login_invited_at: "2026-12-04T00:00:00Z" }))).toBe(true);
    expect(canInvite(crew({ profile_id: "p1" }))).toBe(false);
    expect(canInvite(crew({ active: false }))).toBe(false);
    expect(canInvite(crew({ email: "" }))).toBe(false);
  });

  it("emails a code or a reset only to crew the office has let in", () => {
    expect(mayAskForSigninMail(crew())).toBe(false);
    expect(mayAskForSigninMail(crew({ login_invited_at: "2026-12-04T00:00:00Z" }))).toBe(true);
    expect(mayAskForSigninMail(crew({ profile_id: "p1" }))).toBe(true);
    expect(mayAskForSigninMail(crew({ profile_id: "p1", active: false }))).toBe(false);
    expect(mayAskForSigninMail(crew({ profile_id: "p1", email: null }))).toBe(false);
  });
});

describe("crew sign-in: limits", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

  it("holds a second code for a minute and stops at five an hour", () => {
    expect(maySend("code", [], now)).toBe(true);
    expect(maySend("code", [ago(30)], now)).toBe(false);
    expect(maySend("code", [ago(90)], now)).toBe(true);
    expect(maySend("code", [ago(100), ago(200), ago(300), ago(400), ago(500)], now)).toBe(false);
    expect(maySend("code", [ago(100), ago(200), ago(300), ago(400), ago(4000)], now)).toBe(true);
  });

  it("lets the office send an invite again sooner than a person can ask for codes", () => {
    expect(maySend("invite", [ago(10)], now)).toBe(false);
    expect(maySend("invite", [ago(30)], now)).toBe(true);
  });

  it("gives an invite a week and a reset an hour", () => {
    expect(linkExpiry("invite", now).toISOString()).toBe("2026-12-11T12:00:00.000Z");
    expect(linkExpiry("reset", now).toISOString()).toBe("2026-12-04T13:00:00.000Z");
  });
});

describe("crew sign-in: what people type", () => {
  it("checks a password", () => {
    expect(passwordProblem("short")).toMatch(/at least 8/);
    expect(passwordProblem("        ")).toMatch(/spaces/);
    expect(passwordProblem("x".repeat(73))).toMatch(/72/);
    expect(passwordProblem("good enough", "good enoug")).toMatch(/do not match/);
    expect(passwordProblem("good enough", "good enough")).toBeNull();
  });

  it("tidies an email and a code", () => {
    expect(cleanEmail("  Ann@Example.com ")).toBe("ann@example.com");
    expect(cleanEmail("ann@example")).toBeNull();
    expect(cleanEmail("a b@example.com")).toBeNull();
    expect(cleanEmail(null)).toBeNull();
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode("123-456")).toBe("123456");
    expect(cleanCode("12345")).toBeNull();
    expect(cleanCode("abcdef")).toBeNull();
  });

  it("only ever goes on to a page of this site", () => {
    expect(safeNext("/shifts")).toBe("/shifts");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext(["/a", "/b"])).toBe("/");
  });
});

describe("crew sign-in: the emails", () => {
  it("writes the invite with the link, the address and the sign-in page", () => {
    const m = renderMessage("crew.signin_invite", {
      first_name: "Ann",
      link: "https://app.example/welcome/abc",
      link_expires: "Fri, Dec 11, 2026",
      email: "ann@example.com",
      signin_page: "https://app.example/login",
      company: "Photo Co",
    });
    expect(m.subject).toBe("Set up your Photo Co crew sign-in");
    expect(m.body).toContain("https://app.example/welcome/abc");
    expect(m.body).toContain("ann@example.com");
    expect(m.body).toContain("https://app.example/login");
  });

  it("writes the code and the reset", () => {
    expect(renderMessage("crew.signin_code", { first_name: "Ann", code: "123456", minutes: "60", company: "Photo Co" }).body).toContain("123456");
    expect(renderMessage("crew.password_reset", { first_name: "Ann", link: "https://app.example/welcome/x", minutes: "60", company: "Photo Co" }).body).toContain(
      "https://app.example/welcome/x",
    );
  });

  it("links to the live site, and back to a preview from a preview", () => {
    const headers = { get: (n: string) => ({ "x-forwarded-proto": "https", "x-forwarded-host": "preview-abc.vercel.app" })[n] ?? null };
    expect(signinSiteUrl(headers, { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "app.example.com" })).toBe("https://app.example.com");
    expect(signinSiteUrl(headers, { VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "app.example.com" })).toBe("https://preview-abc.vercel.app");
  });
});

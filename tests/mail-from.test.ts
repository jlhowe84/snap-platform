import { describe, expect, it } from "vitest";
import { fromAddress, fromAddresses, mailKindForAction, replyKind, savedFrom } from "@/lib/mail/from";

const rows = [
  { key: "mail.from_planning", value: " Planning@Snap.example " },
  { key: "mail.from_support", value: "care@snap.example" },
];

describe("the From address", () => {
  it("uses the saved address for each kind", () => {
    expect(fromAddress(rows, "planning", "box@snap.example")).toBe("planning@snap.example");
    expect(fromAddress(rows, "support", "box@snap.example")).toBe("care@snap.example");
  });

  it("falls back to the mailbox when nothing usable is saved", () => {
    expect(fromAddress([], "planning", "Box@snap.example")).toBe("box@snap.example");
    expect(savedFrom([{ key: "mail.from_support", value: "Care <care@snap.example>" }], "support")).toBeNull();
    expect(savedFrom([{ key: "mail.from_support", value: "a@b.example\r\nBcc: x@y.example" }], "support")).toBeNull();
    expect(savedFrom([{ key: "mail.from_support", value: null }], "support")).toBeNull();
  });

  it("lists the saved addresses once", () => {
    expect(fromAddresses(rows)).toEqual(["planning@snap.example", "care@snap.example"]);
    expect(fromAddresses([{ key: "mail.from_planning", value: "a@b.example" }, { key: "mail.from_support", value: "A@b.example" }])).toEqual(["a@b.example"]);
  });

  it("treats queue drafts as planning mail unless they are for parents or support", () => {
    expect(mailKindForAction("chase.request")).toBe("planning");
    expect(mailKindForAction("portal.first_email")).toBe("planning");
    expect(mailKindForAction("support.reply")).toBe("support");
    expect(mailKindForAction("prepay.makeup_offer")).toBe("support");
  });

  it("answers from the address the person wrote to", () => {
    expect(replyKind(rows, ["planning@other-domain.example"])).toBe("planning");
    expect(replyKind(rows, ["Planning@snap.example", "x@y.example"])).toBe("planning");
    expect(replyKind(rows, ["box@snap.example"])).toBe("support");
    expect(replyKind(rows, [])).toBe("support");
    expect(replyKind([], ["planning@snap.example"])).toBe("support");
  });
});

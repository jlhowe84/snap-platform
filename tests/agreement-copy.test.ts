import { describe, expect, it } from "vitest";
import { agreementCopyWords, agreementFilename } from "@/lib/agreement/copy";
import { buildMime, safeFilename } from "@/lib/mail/mime";
import { messageDef, renderMessage } from "@/lib/messages/catalog";

const facts = { signerName: "Pat Coach", league: "River League", company: "Photo Co", photoDays: ["2027-04-17"], signedOn: "2026-11-19" };

describe("agreement copy email", () => {
  it("is in the catalog as an automatic coordinator email", () => {
    expect(messageDef("agreement.signed_copy")).toMatchObject({ group: "coordinators", sends: "auto" });
  });

  it("names the league, the date and the day it was signed", () => {
    const m = renderMessage("agreement.signed_copy", agreementCopyWords(facts));
    expect(m.subject).toBe("Your signed photo day agreement: River League");
    expect(m.body).toContain("Hi Pat,");
    expect(m.body).toContain("on Thu, Nov 19, 2026");
    expect(m.body).toContain("Your date is confirmed: Sat, Apr 17, 2027.");
    expect(m.body).not.toMatch(/\{[a-z_]+\}/);
    expect(m.body).not.toContain("—");
  });

  it("carries the signer's portal link, or points at the one they have", () => {
    const withLink = renderMessage("agreement.signed_copy", agreementCopyWords({ ...facts, portalLink: "https://example.com/p/abc" }));
    expect(withLink.body).toContain("are in your photo day portal: https://example.com/p/abc");
    const without = renderMessage("agreement.signed_copy", agreementCopyWords(facts));
    expect(without.body).toContain("are in your photo day portal: open it with the same link you used to sign");
    expect(without.body).not.toMatch(/https?:/);
  });

  it("lists several photo days and copes with none or no name", () => {
    expect(agreementCopyWords({ ...facts, photoDays: ["2027-04-17", "2027-04-18", "2027-04-24"] }).photo_day).toBe(
      "Sat, Apr 17, 2027, Sun, Apr 18, 2027 and Sat, Apr 24, 2027",
    );
    expect(agreementCopyWords({ ...facts, photoDays: [] }).photo_day).toBe("the date we are holding for you");
    expect(agreementCopyWords({ ...facts, signerName: "  " }).contact).toBe("there");
  });

  it("names the attachment safely", () => {
    expect(agreementFilename("River League")).toBe("Photo day agreement - River League.pdf");
    expect(agreementFilename('Bad"\r\nName/..\\x')).not.toMatch(/["\r\n/\\]/);
  });
});

describe("mail attachments", () => {
  const mail = { from: "box@example.com", to: ["a@example.com"], subject: "Hello", body: "Line one" };
  const pdf = new Uint8Array(200).map((_, i) => i % 251);

  it("builds a multipart message that carries the file intact", () => {
    const mime = buildMime({ ...mail, attachments: [{ filename: "copy.pdf", contentType: "application/pdf", content: pdf }] });
    const boundary = /boundary="([^"]+)"/.exec(mime)![1];
    const parts = mime.split(`--${boundary}`);
    expect(parts).toHaveLength(4);
    expect(parts[3]).toBe("--\r\n");
    expect(parts[1]).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(Buffer.from(parts[1].split("\r\n\r\n")[2].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString()).toBe("Line one");
    expect(parts[2]).toContain('Content-Disposition: attachment; filename="copy.pdf"');
    const encoded = parts[2].split("\r\n\r\n")[1];
    expect(encoded.split("\r\n").every((line) => line.length <= 76)).toBe(true);
    expect(new Uint8Array(Buffer.from(encoded.replace(/\r\n/g, ""), "base64"))).toEqual(pdf);
  });

  it("stays a plain message with no attachments", () => {
    expect(buildMime({ ...mail, attachments: [] })).toBe(buildMime(mail));
  });

  it("keeps a file name from adding a header", () => {
    const mime = buildMime({ ...mail, attachments: [{ filename: 'x.pdf"\r\nBcc: other@example.com', contentType: "application/pdf", content: pdf }] });
    expect(mime.split("\r\n").filter((l) => l.startsWith("Bcc:"))).toHaveLength(0);
    expect(safeFilename("../../etc/passwd")).toBe("etcpasswd");
    expect(safeFilename("///")).toBe("attachment");
  });

  it("refuses an odd content type or an oversized file", () => {
    expect(() => buildMime({ ...mail, attachments: [{ filename: "a", contentType: "application/pdf\r\nX: y", content: pdf }] })).toThrow();
    expect(() => buildMime({ ...mail, attachments: [{ filename: "a", contentType: "application/pdf", content: new Uint8Array(10 * 1024 * 1024 + 1) }] })).toThrow();
  });
});

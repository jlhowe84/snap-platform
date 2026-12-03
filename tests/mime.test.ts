import { describe, expect, it } from "vitest";
import { buildMime, isPlainAddress, toRaw } from "@/lib/mail/mime";

describe("mime", () => {
  const mail = { from: "box@example.com", to: ["a@example.com"], subject: "Hello", body: "Line one\nLine two" };

  const part = (mime: string, n: number) => Buffer.from(mime.split("\r\n\r\n")[n].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString();

  it("builds a message with the plain words", () => {
    const mime = buildMime(mail);
    expect(mime).toContain("From: box@example.com\r\nTo: a@example.com\r\nSubject: Hello\r\n");
    expect(part(mime, 2)).toBe("Line one\r\nLine two");
  });

  // Gmail cuts plain-text-only mail into short lines on the way out, so a
  // long sentence would break in the middle. The HTML part keeps it whole.
  it("always carries an HTML part, so a long line is not cut short", () => {
    const long = "You're booked as photographer for Collingswood Youth Wrestling on Wed, Dec 9, 2026, 4:00 PM to 8:00 PM.";
    const mime = buildMime({ ...mail, body: `Hi Ann,\n\n${long}\n\nYour shifts are here: https://snap.example/shifts?a=1&b=2.\n\nTom & <Co>` });
    expect(mime).toContain("Content-Type: multipart/alternative;");
    const html = part(mime, 3);
    expect(html).toContain(long);
    expect(html).toContain("Hi Ann,<br>\r\n<br>\r\n");
    expect(html).toContain('<a href="https://snap.example/shifts?a=1&amp;b=2">https://snap.example/shifts?a=1&amp;b=2</a>.');
    expect(html).toContain("Tom &amp; &lt;Co&gt;");
  });

  it("uses the formatted version when one was written", () => {
    const mime = buildMime({ ...mail, html: "<strong>Line one</strong>" });
    expect(part(mime, 3)).toBe("<strong>Line one</strong>");
  });

  it("keeps a line break out of the subject", () => {
    const mime = buildMime({ ...mail, subject: "Hi\r\nBcc: other@example.com" });
    expect(mime).toContain("Subject: Hi Bcc: other@example.com\r\n");
    expect(mime.split("\r\n").filter((l) => l.startsWith("Bcc:"))).toHaveLength(0);
  });

  it("encodes a subject that is not plain ASCII", () => {
    const mime = buildMime({ ...mail, subject: "Año nuevo: día de fotos" });
    const line = mime.split("\r\n").find((l) => l.startsWith("Subject:"))!;
    expect(line).toMatch(/^Subject: =\?UTF-8\?B\?/);
  });

  it("refuses anything that is not a plain address", () => {
    expect(isPlainAddress("a@example.com")).toBe(true);
    for (const bad of ["a@example.com, b@example.com", "A <a@example.com>", "a@example.com\r\nBcc: x@y.z", "nobody"]) {
      expect(isPlainAddress(bad)).toBe(false);
      expect(() => buildMime({ ...mail, to: [bad] })).toThrow();
    }
    expect(() => buildMime({ ...mail, to: [] })).toThrow();
  });

  it("encodes for the Gmail API", () => {
    expect(Buffer.from(toRaw(buildMime(mail)), "base64url").toString()).toBe(buildMime(mail));
  });
});

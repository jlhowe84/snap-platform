import { describe, expect, it } from "vitest";
import { cleanHtml, hasFormatting, linkHref, richToText } from "@/lib/mail/rich";
import { buildMime } from "@/lib/mail/mime";

describe("formatted mail", () => {
  it("keeps the allowed formatting and nothing else", () => {
    const clean = cleanHtml('<div onclick="x()" style="color:red">Hi <b class="a">there</b><script>alert(1)</script><img src=x onerror=y> <span>ok</span></div>');
    expect(clean).toBe("<div>Hi <strong>there</strong> ok</div>");
  });

  it("keeps a link only when it is http, https or mailto", () => {
    expect(cleanHtml('<a href="https://snap.example/a?b=1&c=2" target="_blank" onclick="x">shop</a>')).toBe('<a href="https://snap.example/a?b=1&amp;c=2">shop</a>');
    expect(cleanHtml('<a href="javascript:alert(1)">bad</a>')).toBe("bad");
    expect(cleanHtml("<a href='data:text/html,x'>bad</a>")).toBe("bad");
    expect(linkHref("mailto:help@snap.example")).toBe("mailto:help@snap.example");
  });

  it("escapes loose angle brackets and closes what was left open", () => {
    expect(cleanHtml("1 < 2 <b>bold")).toBe("1 &lt; 2 <strong>bold</strong>");
    expect(cleanHtml('"><svg onload=alert(1)>x</svg>after')).toBe('"&gt;after');
  });

  it("writes the plain version with lists and links spelled out", () => {
    const clean = cleanHtml('<p>Hi Sam,</p><ul><li>One</li><li><b>Two</b></li></ul><ol><li>A</li><li>B</li></ol><p>See <a href="https://snap.example/x">the shop</a>.</p>');
    expect(richToText(clean)).toBe("Hi Sam,\n\n- One\n- Two\n\n1. A\n2. B\nSee the shop (https://snap.example/x).");
    expect(hasFormatting(clean)).toBe(true);
    expect(hasFormatting(cleanHtml("<div>plain</div><div><br></div>"))).toBe(false);
  });

  it("sends both versions, and attachments around them", () => {
    const mime = buildMime({ from: "a@snap.example", to: ["b@x.example"], subject: "Hi", body: "Hello", html: "<strong>Hello</strong>" });
    expect(mime).toContain("Content-Type: multipart/alternative;");
    expect(mime).toContain('Content-Type: text/html; charset="UTF-8"');
    expect(mime).toContain(Buffer.from("<strong>Hello</strong>").toString("base64"));
    const both = buildMime({
      from: "a@snap.example", to: ["b@x.example"], subject: "Hi", body: "Hello", html: "<em>Hello</em>",
      attachments: [{ filename: "a.pdf", contentType: "application/pdf", content: new Uint8Array([1, 2, 3]) }],
    });
    expect(both.indexOf("multipart/mixed")).toBeLessThan(both.indexOf("multipart/alternative"));
    expect(both).toContain('filename="a.pdf"');
  });
});

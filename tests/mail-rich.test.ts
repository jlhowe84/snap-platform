import { describe, expect, it } from "vitest";
import { cleanHtml, hasFormatting, linkHref, richToText, textColor } from "@/lib/mail/rich";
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

describe("size, color and tables", () => {
  it("keeps a size and a color only as checked values", () => {
    expect(cleanHtml('<font size="5" color="#B91C1C" face="Comic Sans">Big</font>')).toBe('<span style="color:#b91c1c;font-size:18px">Big</span>');
    expect(cleanHtml('<span style="font-size: x-large; color: rgb(29, 78, 216); position:fixed; background:url(x)">Hi</span>')).toBe(
      '<span style="color:#1d4ed8;font-size:24px">Hi</span>',
    );
    expect(cleanHtml('<span style="font-size:300px;color:expression(alert(1))">x</span> y')).toBe("x y");
    expect(cleanHtml('<span style="color:red&quot; onmouseover=&quot;x">x</span>')).toBe("x");
  });

  it("closes the right thing when a plain span sits inside a kept one", () => {
    expect(cleanHtml('<font color="#000000">a<span>b</span>c</font>d')).toBe('<span style="color:#000000">abc</span>d');
    expect(textColor("#abc")).toBe("#aabbcc");
    expect(textColor("rgb(300, 0, 0)")).toBeNull();
    expect(textColor("url(javascript:x)")).toBeNull();
  });

  it("keeps a table with a fixed look and writes it as lines in the plain version", () => {
    const clean = cleanHtml('<table class="x" style="width:7777px" onclick="y"><tbody><tr><th>Team</th><th>Time</th></tr><tr><td>U8 Red</td><td>9:00</td></tr></tbody></table>');
    expect(clean).toContain('<table style="border-collapse:collapse">');
    expect(clean).not.toContain("7777");
    expect(clean).not.toContain("onclick");
    expect(richToText(clean)).toBe("Team | Time\nU8 Red | 9:00");
    expect(hasFormatting(clean)).toBe(true);
  });
});

describe("saved reply signature blank", () => {
  it("is taken out when the signature is already in the box, else becomes the sender's name", async () => {
    const { fillSavedReply } = await import("@/lib/support/saved");
    expect(fillSavedReply("Hi {first_name},\n\nDone.\n\n{signature}", { customerName: "Pat Lee", myName: "Sam Ray", hasSignature: true })).toBe("Hi Pat,\n\nDone.");
    expect(fillSavedReply("Done.\n\n{signature}", { myName: "Sam Ray" })).toBe("Done.\n\nSam Ray");
  });
});
